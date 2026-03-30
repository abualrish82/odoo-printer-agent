"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JobProcessor = void 0;
class JobProcessor {
    constructor(apiClient, printerManager) {
        this.isRunning = false;
        this.pollInterval = null;
        this.heartbeatInterval = null;
        this.heartbeatCount = 0;
        this.apiClient = apiClient;
        this.printerManager = printerManager;
    }
    start() {
        if (this.isRunning)
            return;
        this.isRunning = true;
        console.log('Job processor started');
        // Report printers immediately on start
        this.reportPrinters();
        // Start heartbeat every 30 seconds
        this.heartbeatInterval = setInterval(() => {
            this.sendHeartbeat();
        }, 30000);
        // Start polling every 2 seconds for near-instant job pickup
        this.pollInterval = setInterval(() => {
            this.pollJobs();
        }, 2000);
        // Initial poll
        this.sendHeartbeat();
        this.pollJobs();
    }
    stop() {
        this.isRunning = false;
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
            this.pollInterval = null;
        }
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
        console.log('Job processor stopped');
    }
    async reportPrinters() {
        try {
            const printers = this.printerManager.getAllPrinters();
            console.log(`Reporting ${printers.length} printers to Odoo...`);
            const result = await this.apiClient.reportPrinters(printers);
            if (result.success) {
                console.log(`Printers reported: ${result.message}`);
            }
        }
        catch (error) {
            console.error('Report printers error:', error.message);
        }
    }
    async sendHeartbeat() {
        try {
            const result = await this.apiClient.heartbeat();
            if (result.pending_jobs > 0) {
                console.log(`${result.pending_jobs} pending jobs`);
            }
            // Report printers every 5 heartbeats (2.5 minutes)
            this.heartbeatCount++;
            if (this.heartbeatCount >= 5) {
                this.heartbeatCount = 0;
                await this.reportPrinters();
            }
        }
        catch (error) {
            console.error('Heartbeat error:', error);
        }
    }
    async pollJobs() {
        if (!this.isRunning)
            return;
        try {
            const result = await this.apiClient.getJobs();
            if (result.success && result.jobs.length > 0) {
                console.log(`Processing ${result.jobs.length} jobs`);
                for (const job of result.jobs) {
                    await this.processJob(job);
                }
            }
        }
        catch (error) {
            console.error('Poll jobs error:', error);
        }
    }
    async processJob(job) {
        const printerName = job.system_printer_name || job.printer_name;
        console.log(`Processing job ${job.name} for printer ${printerName}`);
        try {
            const result = await this.printerManager.printJob(job, printerName);
            await this.apiClient.reportJobResult(job.id, result.success, result.message || result.error || '');
            console.log(`Job ${job.name}: ${result.success ? 'completed' : 'failed'}`);
        }
        catch (error) {
            console.error(`Job ${job.name} error:`, error.message);
            await this.apiClient.reportJobResult(job.id, false, error.message);
        }
    }
}
exports.JobProcessor = JobProcessor;
