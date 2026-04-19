'use strict';

const net = require('net');

const PLUGIN_NAME = 'homebridge-telnet-matrix';
const PLATFORM_NAME = 'TelnetMatrixPlatform';

module.exports = (api) => {
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, TelnetMatrixPlatform);
};

class TelnetMatrixPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config || {};
    this.api = api;
    this.accessories = [];
    this.Service = api.hap.Service;
    this.Characteristic = api.hap.Characteristic;
    this.UUIDGen = api.hap.uuid;

    this.api.on('didFinishLaunching', () => {
      this.log.info('Finished launching Telnet Matrix platform');
      this.discoverDevices();
    });
  }

  configureAccessory(accessory) {
    this.log.info(`Loaded cached accessory: ${accessory.displayName}`);
    this.accessories.push(accessory);
  }

  discoverDevices() {
    const devices = Array.isArray(this.config.devices) ? this.config.devices : [];

    if (devices.length === 0) {
      this.log.warn('No devices configured under "devices".');
      return;
    }

    for (const deviceConfig of devices) {
      if (!deviceConfig.name || !deviceConfig.host) {
        this.log.warn('Skipping device with missing required fields "name" or "host".');
        continue;
      }

      const uuid = this.UUIDGen.generate(`${PLUGIN_NAME}:${deviceConfig.name}:${deviceConfig.host}`);
      const existingAccessory = this.accessories.find((acc) => acc.UUID === uuid);

      if (existingAccessory) {
        this.log.info(`Restoring existing accessory from cache: ${deviceConfig.name}`);
        existingAccessory.context.device = deviceConfig;
        new TelnetMatrixAccessory(this, existingAccessory, deviceConfig);
      } else {
        this.log.info(`Adding new accessory: ${deviceConfig.name}`);
        const accessory = new this.api.platformAccessory(deviceConfig.name, uuid);
        accessory.context.device = deviceConfig;

        new TelnetMatrixAccessory(this, accessory, deviceConfig);

        this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      }
    }
  }
}

class TelnetMatrixAccessory {
  constructor(platform, accessory, config) {
    this.platform = platform;
    this.accessory = accessory;
    this.config = config;

    this.log = platform.log;
    this.Service = platform.Service;
    this.Characteristic = platform.Characteristic;

    this.name = config.name;
    this.host = config.host;
    this.port = Number(config.port || 4999);
    this.timeoutMs = Number(config.timeoutMs || 5000);
    this.pollIntervalSeconds = Number(config.pollIntervalSeconds || 30);
    this.idleTimeoutMs = Number(config.idleTimeoutMs || 300);
    this.commandTerminator = config.commandTerminator === 'crlf' ? '\r\n' : '\r';

    this.inputs = Array.isArray(config.inputs) && config.inputs.length > 0
      ? config.inputs
      : this.defaultInputs();

    this.active = this.Characteristic.Active.ACTIVE;
    this.activeIdentifier = 1;
    this.pollTimer = null;
    this.refreshInProgress = false;

    this.setupAccessory();
    this.startPolling();
  }

  defaultInputs() {
    return [
      { id: 1, name: 'Input 1' },
      { id: 2, name: 'Input 2' },
      { id: 3, name: 'Input 3' },
      { id: 4, name: 'Input 4' },
      { id: 5, name: 'Input 5' },
      { id: 6, name: 'Input 6' },
      { id: 7, name: 'Input 7' },
      { id: 8, name: 'Input 8' }
    ];
  }

  setupAccessory() {
    this.accessory.category = this.platform.api.hap.Categories.TELEVISION;

    let infoService = this.accessory.getService(this.Service.AccessoryInformation);
    if (!infoService) {
      infoService = this.accessory.addService(this.Service.AccessoryInformation);
    }

    infoService
      .setCharacteristic(this.Characteristic.Manufacturer, this.config.manufacturer || 'Custom')
      .setCharacteristic(this.Characteristic.Model, this.config.model || 'Telnet Matrix Switch')
      .setCharacteristic(this.Characteristic.SerialNumber, this.config.serialNumber || `${this.host}:${this.port}`);

    let tvService = this.accessory.getService(this.Service.Television);
    if (!tvService) {
      tvService = this.accessory.addService(this.Service.Television, this.name, 'television');
    }

    this.tvService = tvService;

    this.tvService
      .setCharacteristic(this.Characteristic.ConfiguredName, this.name)
      .setCharacteristic(
        this.Characteristic.SleepDiscoveryMode,
        this.Characteristic.SleepDiscoveryMode.ALWAYS_DISCOVERABLE
      );

    this.tvService.getCharacteristic(this.Characteristic.Active)
      .onGet(this.handleGetActive.bind(this))
      .onSet(this.handleSetActive.bind(this));

    this.tvService.getCharacteristic(this.Characteristic.ActiveIdentifier)
      .onGet(this.handleGetActiveIdentifier.bind(this))
      .onSet(this.handleSetActiveIdentifier.bind(this));

    this.tvService.getCharacteristic(this.Characteristic.RemoteKey)
      .onSet(this.handleRemoteKey.bind(this));

    this.tvService.getCharacteristic(this.Characteristic.CurrentMediaState)
      .updateValue(this.Characteristic.CurrentMediaState.PLAY);

    this.tvService.getCharacteristic(this.Characteristic.TargetMediaState)
      .onSet((value) => {
        this.log.debug(`${this.name}: TargetMediaState set to ${value}`);
      });

    this.createInputSources();
  }

  createInputSources() {
    const existingInputServices = this.accessory.services.filter(
      (service) => service.UUID === this.Service.InputSource.UUID
    );

    for (const oldService of existingInputServices) {
      this.accessory.removeService(oldService);
    }

    for (const input of this.inputs) {
      const subtype = `input-${input.id}`;
      const inputService = this.accessory.addService(this.Service.InputSource, input.name, subtype);

      inputService
        .setCharacteristic(this.Characteristic.Identifier, input.id)
        .setCharacteristic(this.Characteristic.ConfiguredName, input.name)
        .setCharacteristic(this.Characteristic.IsConfigured, this.Characteristic.IsConfigured.CONFIGURED)
        .setCharacteristic(
          this.Characteristic.InputSourceType,
          this.Characteristic.InputSourceType.HDMI
        );

      this.tvService.addLinkedService(inputService);
    }
  }

  async handleGetActive() {
    return this.active;
  }

  async handleSetActive(value) {
    this.log.debug(`${this.name}: Active set to ${value}`);
    this.active = value;
  }

  async handleGetActiveIdentifier() {
    return this.activeIdentifier;
  }

  async handleSetActiveIdentifier(value) {
    const inputId = Number(value);

    this.log.info(`${this.name}: selecting input ${inputId}`);

    await this.setInput(inputId);

    this.activeIdentifier = inputId;
    this.tvService.updateCharacteristic(this.Characteristic.ActiveIdentifier, inputId);
    this.tvService.updateCharacteristic(this.Characteristic.Active, this.Characteristic.Active.ACTIVE);

    // Refresh after setting so HomeKit stays honest if the device disagrees.
    setTimeout(() => {
      this.refreshState();
    }, 500);
  }

  async handleRemoteKey(value) {
    const keyMap = {
      [this.Characteristic.RemoteKey.ARROW_RIGHT]: 'next',
      [this.Characteristic.RemoteKey.ARROW_LEFT]: 'previous'
    };

    const action = keyMap[value];
    if (!action) {
      this.log.debug(`${this.name}: ignoring unsupported remote key ${value}`);
      return;
    }

    this.log.info(`${this.name}: remote key action ${action}`);

    if (action === 'next') {
      await this.sendCommand('sw +');
    } else if (action === 'previous') {
      await this.sendCommand('sw -');
    }

    await this.refreshState();
  }

  async setInput(inputId) {
    if (!Number.isInteger(inputId) || inputId < 1 || inputId > 8) {
      throw new Error(`Invalid input id: ${inputId}`);
    }

    const command = `sw i0${inputId}`;
    const response = await this.sendCommand(command);

    this.log.debug(`${this.name}: response to "${command}" => ${JSON.stringify(response)}`);
  }

  async getCurrentInput() {
    const response = await this.sendCommand('read');
    this.log.debug(`${this.name}: response to "read" => ${JSON.stringify(response)}`);

    const parsed = this.parseInputFromResponse(response);

    if (!parsed) {
      throw new Error(`Unable to parse current input from response: ${JSON.stringify(response)}`);
    }

    return parsed;
  }

  parseInputFromResponse(response) {
    if (!response) {
      return null;
    }

    const match = response.match(/Input\s*:?\s*0?([1-8])/i);
    if (match) {
      return Number(match[1]);
    }

    const selectedMatch = response.match(/(?:i|in|input)\s*0?([1-8])/i);
    if (selectedMatch) {
      return Number(selectedMatch[1]);
    }

    const lines = response.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      const lineMatch = line.match(/0?([1-8])$/);
      if (lineMatch) {
        return Number(lineMatch[1]);
      }
    }

    return null;
  }

  async refreshState() {
    if (this.refreshInProgress) {
      this.log.debug(`${this.name}: refresh already in progress, skipping`);
      return;
    }

    this.refreshInProgress = true;

    try {
      const currentInput = await this.getCurrentInput();

      if (currentInput !== this.activeIdentifier) {
        this.log.info(`${this.name}: current input is ${currentInput}`);
      }

      this.activeIdentifier = currentInput;
      this.tvService.updateCharacteristic(this.Characteristic.ActiveIdentifier, currentInput);
      this.tvService.updateCharacteristic(this.Characteristic.Active, this.Characteristic.Active.ACTIVE);
    } catch (error) {
      this.log.warn(`${this.name}: failed to refresh state: ${error.message}`);
    } finally {
      this.refreshInProgress = false;
    }
  }

  startPolling() {
    if (!this.pollIntervalSeconds || this.pollIntervalSeconds <= 0) {
      this.log.info(`${this.name}: polling disabled`);
      return;
    }

    this.refreshState();

    this.pollTimer = setInterval(() => {
      this.refreshState();
    }, this.pollIntervalSeconds * 1000);

    this.log.info(`${this.name}: polling every ${this.pollIntervalSeconds} seconds`);
  }

  sendCommand(command) {
    return new Promise((resolve, reject) => {
      let response = '';
      let settled = false;
      let idleTimer = null;

      const socket = new net.Socket();

      const finish = (err, result) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(overallTimeout);

        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }

        try {
          socket.destroy();
        } catch (destroyError) {
          // ignore
        }

        if (err) {
          reject(err);
        } else {
          resolve((result || '').trim());
        }
      };

      const resetIdleTimer = () => {
        if (idleTimer) {
          clearTimeout(idleTimer);
        }

        idleTimer = setTimeout(() => {
          finish(null, response);
        }, this.idleTimeoutMs);
      };

      const overallTimeout = setTimeout(() => {
        // If we received *something*, return it instead of hard failing.
        if (response.length > 0) {
          finish(null, response);
          return;
        }

        finish(new Error(`Timed out after ${this.timeoutMs}ms sending command "${command}"`));
      }, this.timeoutMs);

      socket.on('connect', () => {
        this.log.debug(`${this.name}: connected to ${this.host}:${this.port}`);
        socket.write(`${command}${this.commandTerminator}`);
        resetIdleTimer();
      });

      socket.on('data', (data) => {
        response += data.toString();
        resetIdleTimer();
      });

      socket.on('end', () => {
        finish(null, response);
      });

      socket.on('close', () => {
        if (response.length > 0) {
          finish(null, response);
        }
      });

      socket.on('timeout', () => {
        if (response.length > 0) {
          finish(null, response);
        } else {
          finish(new Error(`Socket timeout after ${this.timeoutMs}ms sending command "${command}"`));
        }
      });

      socket.on('error', (error) => {
        finish(new Error(`Socket error: ${error.message}`));
      });

      socket.setTimeout(this.timeoutMs);
      socket.connect(this.port, this.host);
    });
  }
}