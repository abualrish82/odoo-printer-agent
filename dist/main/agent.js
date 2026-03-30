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
exports.PrintAgent = void 0;
const os = __importStar(require("os"));
const electron_1 = require("electron");
const api_client_1 = require("./api-client");
const printer_manager_1 = require("./printer-manager");
const job_processor_1 = require("./job-processor");
const config_1 = require("../shared/config");
class PrintAgent {
    constructor() {
        this.config = new config_1.Config();
        this.apiClient = new api_client_1.OdooApiClient(this.config.getOdooUrl());
        this.printerManager = new printer_manager_1.PrinterManager();
        this.status = {
            state: 'offline',
            isPaired: this.config.isPaired(),
            printerCount: 0,
        };
    }
    /**
     * Initialize the agent
     */
    async initialize() {
        console.log('Initializing Print Agent...');
        console.log('Agent version:', this.getVersion());
        console.log('OS:', os.platform(), os.release());
        // Discover printers
        const printers = await this.printerManager.discoverPrinters();
        this.status.printerCount = printers.length;
        console.log(`Discovered ${printers.length} printers`);
        // Load config
        if (this.config.isPaired()) {
            const token = this.config.getAccessToken();
            if (token) {
                this.apiClient.setAccessToken(token);
            }
            // Start heartbeat and job processing
            await this.start();
        }
        else {
            console.log('Agent not paired. Waiting for pairing...');
        }
    }
    /**
     * Pair agent with Odoo
     */
    async pair(pairingCode) {
        console.log('Pairing agent with code:', pairingCode);
        const agentInfo = this.getAgentInfo();
        const result = await this.apiClient.pair(pairingCode, agentInfo);
        if (result.success && result.access_token && result.agent_id) {
            // Save pairing info
            this.config.setAccessToken(result.access_token);
            this.config.setAgentId(result.agent_id);
            this.status.isPaired = true;
            console.log('Pairing successful, agent ID:', result.agent_id);
            // Start agent
            await this.start();
        }
        else {
            console.error('Pairing failed:', result.message);
        }
        return result;
    }
    /**
     * Start agent (heartbeat and job processing)
     */
    async start() {
        const agentId = this.config.getAgentId();
        if (!agentId) {
            console.error('Cannot start: Agent ID not set');
            return;
        }
        console.log('Starting agent services...');
        // Start heartbeat
        this.startHeartbeat();
        // Start job processor
        const pollInterval = this.config.get().pollInterval;
        this.jobProcessor = new job_processor_1.JobProcessor(this.printerManager, this.apiClient, agentId, pollInterval);
        await this.jobProcessor.startProcessing();
        this.status.state = 'online';
        console.log('Agent online and ready');
    }
    /**
     * Start heartbeat to Odoo
     */
    startHeartbeat() {
        const agentId = this.config.getAgentId();
        if (!agentId) {
            return;
        }
        const interval = this.config.get().heartbeatInterval * 1000;
        // Send heartbeat immediately
        this.sendHeartbeat();
        // Then send periodically
        this.heartbeatInterval = setInterval(() => {
            this.sendHeartbeat();
        }, interval);
    }
    /**
     * Send heartbeat to Odoo
     */
    async sendHeartbeat() {
        const agentId = this.config.getAgentId();
        if (!agentId) {
            return;
        }
        const agentInfo = this.getAgentInfo();
        try {
            const success = await this.apiClient.sendHeartbeat(agentId, agentInfo);
            if (success) {
                this.status.lastHeartbeat = new Date();
                this.status.state = 'online';
            }
            else {
                console.warn('Heartbeat failed');
                this.status.state = 'error';
            }
        }
        catch (error) {
            console.error('Heartbeat error:', error.message);
            this.status.state = 'error';
        }
    }
    /**
     * Stop heartbeat
     */
    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = undefined;
        }
    }
    /**
     * Shutdown agent
     */
    async shutdown() {
        console.log('Shutting down agent...');
        this.stopHeartbeat();
        if (this.jobProcessor) {
            this.jobProcessor.stopProcessing();
        }
        this.apiClient.disconnectWebSocket();
        this.status.state = 'offline';
    }
    /**
     * Get agent info
     */
    getAgentInfo() {
        return {
            version: this.getVersion(),
            os: `${os.platform()} ${os.release()}`,
            hostname: os.hostname(),
            ip_address: this.getLocalIpAddress(),
        };
    }
    /**
     * Get local IP address
     */
    getLocalIpAddress() {
        const interfaces = os.networkInterfaces();
        for (const name of Object.keys(interfaces)) {
            const iface = interfaces[name];
            if (!iface)
                continue;
            for (const addr of iface) {
                // Skip internal and IPv6 addresses
                if (!addr.internal && addr.family === 'IPv4') {
                    return addr.address;
                }
            }
        }
        return '127.0.0.1';
    }
    /**
     * Get agent version
     */
    getVersion() {
        return electron_1.app.getVersion() || '1.0.0';
    }
    /**
     * Get agent status
     */
    getStatus() {
        return { ...this.status };
    }
    /**
     * Update Odoo URL
     */
    setOdooUrl(url) {
        this.config.setOdooUrl(url);
        this.apiClient.setBaseUrl(url);
    }
    /**
     * Test connection to Odoo
     */
    async testConnection() {
        return await this.apiClient.testConnection();
    }
    /**
     * Get configuration
     */
    getConfig() {
        return this.config;
    }
    /**
     * Get printer manager
     */
    getPrinterManager() {
        return this.printerManager;
    }
    /**
     * Refresh printers
     */
    async refreshPrinters() {
        const printers = await this.printerManager.discoverPrinters();
        this.status.printerCount = printers.length;
    }
    /**
     * Unpair agent
     */
    async unpair() {
        await this.shutdown();
        this.config.clearPairing();
        this.status.isPaired = false;
    }
}
exports.PrintAgent = PrintAgent;
