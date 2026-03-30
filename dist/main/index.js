"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path = __importStar(require("path"));
const printer_manager_1 = require("./printer-manager");
const api_client_1 = require("./api-client");
const job_processor_1 = require("./job-processor");
const config_1 = require("../shared/config");
let mainWindow = null;
let tray = null;
let printerManager;
let apiClient;
let jobProcessor;
let configManager;
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
        },
        icon: path.join(__dirname, '../../assets/icon.png'),
        show: true,
    });
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
    mainWindow.on('close', (event) => {
        event.preventDefault();
        mainWindow?.hide();
    });
    mainWindow.on('ready-to-show', () => {
        // Don't show on ready, let tray handle it
    });
}
function createTray() {
    const iconPath = path.join(__dirname, '../../assets/icon.png');
    const icon = electron_1.nativeImage.createFromPath(iconPath);
    tray = new electron_1.Tray(icon.resize({ width: 16, height: 16 }));
    updateTrayMenu();
    tray.on('double-click', () => {
        mainWindow?.show();
    });
    tray.setToolTip('Odoo Print Agent');
}
function updateTrayMenu() {
    const config = configManager?.getConfig();
    const isPaired = config?.agentId ? true : false;
    const isConnected = apiClient?.isConnected() || false;
    const contextMenu = electron_1.Menu.buildFromTemplate([
        {
            label: `Status: ${isConnected ? 'Connected' : isPaired ? 'Disconnected' : 'Not Paired'}`,
            enabled: false,
        },
        { type: 'separator' },
        {
            label: 'Open Agent',
            click: () => mainWindow?.show(),
        },
        {
            label: 'Refresh Printers',
            click: () => printerManager?.discoverPrinters(),
        },
        { type: 'separator' },
        {
            label: 'Quit',
            click: () => {
                mainWindow?.destroy();
                electron_1.app.quit();
            },
        },
    ]);
    tray?.setContextMenu(contextMenu);
}
async function initializeAgent() {
    configManager = new config_1.ConfigManager();
    printerManager = new printer_manager_1.PrinterManager();
    const config = configManager.getConfig();
    if (config.odooUrl) {
        apiClient = new api_client_1.ApiClient(config.odooUrl);
        if (config.agentId && config.accessToken) {
            apiClient.setCredentials(config.agentId, config.accessToken);
            // Start job processor
            jobProcessor = new job_processor_1.JobProcessor(apiClient, printerManager);
            jobProcessor.start();
        }
    }
    // Set up IPC handlers
    setupIpcHandlers();
}
function setupIpcHandlers() {
    electron_1.ipcMain.handle('get-config', () => configManager.getConfig());
    electron_1.ipcMain.handle('save-config', (_, config) => {
        configManager.saveConfig(config);
        return { success: true };
    });
    electron_1.ipcMain.handle('get-printers', () => printerManager.getAllPrinters());
    electron_1.ipcMain.handle('refresh-printers', async () => {
        await printerManager.discoverPrinters();
        return printerManager.getAllPrinters();
    });
    electron_1.ipcMain.handle('test-print', async (_, printerName) => {
        return await printerManager.testPrint(printerName);
    });
    electron_1.ipcMain.handle('pair-agent', async (_, { odooUrl, pairingCode }) => {
        try {
            apiClient = new api_client_1.ApiClient(odooUrl);
            const result = await apiClient.pair(pairingCode, 'Odoo Print Agent', '1.0.0');
            if (result.success) {
                configManager.saveConfig({
                    odooUrl,
                    agentId: result.agent_id,
                    accessToken: result.token,
                });
                // Start job processor
                jobProcessor = new job_processor_1.JobProcessor(apiClient, printerManager);
                jobProcessor.start();
                updateTrayMenu();
            }
            return result;
        }
        catch (error) {
            return { success: false, message: error.message };
        }
    });
    electron_1.ipcMain.handle('get-status', () => ({
        isPaired: !!configManager.getConfig().agentId,
        isConnected: apiClient?.isConnected() || false,
        printerCount: printerManager.getAllPrinters().length,
    }));
}
electron_1.app.whenReady().then(async () => {
    await initializeAgent();
    createWindow();
    createTray();
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});
electron_1.app.on('window-all-closed', () => {
    // Don't quit on window close, keep running in tray
});
electron_1.app.on('before-quit', () => {
    jobProcessor?.stop();
    mainWindow?.destroy();
});
