"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiClient = void 0;
const axios_1 = __importDefault(require("axios"));
class ApiClient {
    constructor(baseUrl) {
        this.agentId = null;
        this.accessToken = null;
        this.connected = false;
        this.client = axios_1.default.create({
            baseURL: baseUrl,
            timeout: 10000,
            headers: { 'Content-Type': 'application/json' },
        });
    }
    setCredentials(agentId, token) {
        this.agentId = agentId;
        this.accessToken = token;
        this.connected = true;
    }
    isConnected() {
        return this.connected && this.agentId !== null;
    }
    async pair(pairingCode, agentName, version) {
        try {
            const response = await this.client.post('/direct_print/agent/pair', {
                jsonrpc: '2.0',
                method: 'call',
                params: {
                    pairing_code: pairingCode,
                    agent_name: agentName,
                    agent_version: version,
                    os_info: process.platform,
                },
            });
            const result = response.data.result;
            if (result.success) {
                this.setCredentials(result.agent_id, result.token);
            }
            return result;
        }
        catch (error) {
            console.error('Pairing failed:', error.message);
            return { success: false, message: error.message };
        }
    }
    async heartbeat() {
        if (!this.agentId || !this.accessToken) {
            return { success: false, pending_jobs: 0 };
        }
        try {
            const response = await this.client.post('/direct_print/agent/heartbeat', {
                jsonrpc: '2.0',
                method: 'call',
                params: {
                    agent_id: this.agentId,
                    token: this.accessToken,
                    status: 'online',
                },
            });
            this.connected = true;
            return response.data.result;
        }
        catch (error) {
            console.error('Heartbeat failed:', error.message);
            this.connected = false;
            return { success: false, pending_jobs: 0 };
        }
    }
    async getJobs() {
        if (!this.agentId || !this.accessToken) {
            return { success: false, jobs: [] };
        }
        try {
            const response = await this.client.post(`/direct_print/agent/jobs/${this.agentId}`, {
                jsonrpc: '2.0',
                method: 'call',
                params: { token: this.accessToken },
            });
            return response.data.result;
        }
        catch (error) {
            console.error('Get jobs failed:', error.message);
            return { success: false, jobs: [] };
        }
    }
    async reportJobResult(jobId, success, message) {
        try {
            await this.client.post('/direct_print/agent/job_result', {
                jsonrpc: '2.0',
                method: 'call',
                params: {
                    job_id: jobId,
                    token: this.accessToken,
                    success,
                    message,
                },
            });
        }
        catch (error) {
            console.error('Report job result failed:', error.message);
        }
    }
    async reportPrinters(printers) {
        if (!this.agentId || !this.accessToken) {
            return { success: false };
        }
        try {
            const response = await this.client.post('/direct_print/agent/report_printers', {
                jsonrpc: '2.0',
                method: 'call',
                params: {
                    agent_id: this.agentId,
                    token: this.accessToken,
                    printers: printers.map(p => ({
                        name: p.name,
                        driver: p.driver,
                        connection: p.connection,
                        isDefault: p.isDefault,
                    })),
                },
            });
            console.log('Reported printers to Odoo:', response.data.result);
            return response.data.result;
        }
        catch (error) {
            console.error('Report printers failed:', error.message);
            return { success: false };
        }
    }
}
exports.ApiClient = ApiClient;
