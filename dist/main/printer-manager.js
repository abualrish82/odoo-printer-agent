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
exports.PrinterManager = void 0;
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const util_1 = require("util");
const child_process_1 = require("child_process");
const escpos_driver_1 = require("../printers/escpos-driver");
const exec = (0, util_1.promisify)(child_process_1.exec);
class PrinterManager {
    constructor() {
        this.printers = new Map();
        this.escPosDriver = new escpos_driver_1.EscPosDriver();
    }
    async discoverPrinters() {
        console.log('Discovering printers...');
        this.printers.clear();
        try {
            if (os.platform() === 'win32') {
                const { stdout } = await exec('powershell -Command "Get-Printer | Select-Object Name, DriverName, PortName, Default | ConvertTo-Json"');
                let printerList = [];
                try {
                    const parsed = JSON.parse(stdout);
                    printerList = Array.isArray(parsed) ? parsed : [parsed];
                }
                catch {
                    console.log('No printers found or parse error');
                }
                for (const p of printerList) {
                    if (p && p.Name) {
                        const printer = {
                            id: p.Name,
                            name: p.Name,
                            driver: p.DriverName || 'Unknown',
                            connection: p.PortName || 'Unknown',
                            isDefault: p.Default === true,
                        };
                        this.printers.set(printer.id, printer);
                    }
                }
            }
            else {
                try {
                    const { stdout } = await exec('lpstat -p -d');
                    const lines = stdout.split('\n');
                    for (const line of lines) {
                        const match = line.match(/printer\s+(\S+)/);
                        if (match) {
                            const name = match[1];
                            const printer = {
                                id: name,
                                name: name,
                                driver: 'CUPS',
                                connection: 'Local',
                                isDefault: line.includes('is the system default'),
                            };
                            this.printers.set(printer.id, printer);
                        }
                    }
                }
                catch {
                    console.log('lpstat not available');
                }
            }
            console.log(`Found ${this.printers.size} printers`);
        }
        catch (error) {
            console.error('Printer discovery failed:', error.message);
        }
    }
    getAllPrinters() {
        return Array.from(this.printers.values());
    }
    async printJob(job, printerName) {
        console.log(`Printing job ${job.name} to ${printerName}`);
        console.log('Job Details:', JSON.stringify(job, null, 2));
        const printer = Array.from(this.printers.values()).find(p => p.name === printerName || p.id === printerName);
        if (!printer) {
            return { success: false, error: `Printer ${printerName} not found` };
        }
        try {
            let result;
            const copies = job.copies || 1;
            const { ConfigManager } = require('../shared/config');
            const configManager = new ConfigManager();
            const fontScale = configManager.getConfig().fontScale || 1;
            console.log(`Processing ${copies} copy/copies for job ${job.name}, fontScale=${fontScale}...`);
            
            // For image jobs: process once, handle copies, send
            if (job.content_type === 'image') {
                console.log('Pre-processing image with fontScale=' + fontScale + '...');
                const imageBuffer = Buffer.from(job.content_binary || '', 'base64');
                const escPosData = await this.escPosDriver.imageToEscPos(imageBuffer, 80, fontScale);
                
                // Build the final buffer: all copies + optional drawer command at the end
                const parts = Array(copies).fill(escPosData);
                if (job.open_cash_drawer) {
                    parts.push(Buffer.from([0x1B, 0x70, 0x00, 0x19, 0xFA])); // Cash drawer in same stream
                    console.log('Cash drawer command included in print stream');
                }
                const finalData = Buffer.concat(parts);
                console.log('Sending', copies, 'copies (', finalData.length, 'bytes)...');
                result = await this.escPosDriver.sendToPrinter(finalData, printer);
            } else {
                switch (job.content_type) {
                    case 'html':
                        result = await this.printHtml(job.content_html || '', printer);
                        break;
                    case 'escpos':
                        result = await this.printEscPos(job.content_text || '', printer);
                        break;
                    case 'pdf':
                        result = await this.printPdf(job.content_binary || '', printer);
                        break;
                    case 'text':
                        result = await this.printText(job.content_text || '', printer);
                        break;
                    default:
                        result = { success: false, error: `Unsupported content type: ${job.content_type}` };
                }
                
                // Cash drawer for non-image jobs (separate command)
                if (job.open_cash_drawer) {
                    console.log('Opening cash drawer...');
                    try { await this.escPosDriver.openCashDrawer(printer); }
                    catch (e) { console.error('Cash drawer error:', e.message); }
                }
            }
            
            return result;
        }
        catch (error) {
            return { success: false, error: error.message };
        }
    }
    async printHtml(html, printer) {
        if (this.isThermalPrinter(printer)) {
            const { ConfigManager } = require('../shared/config');
            const configManager = new ConfigManager();
            const fontScale = configManager.getConfig().fontScale || 1;
            return await this.escPosDriver.print(html, printer, fontScale);
        }
        else {
            return await this.printViaSystem(html, printer, 'html');
        }
    }
    async printEscPos(commands, printer) {
        return await this.escPosDriver.printRaw(commands, printer);
    }
    async printPdf(pdfBase64, printer) {
        if (!pdfBase64) {
            return { success: false, error: 'No PDF content' };
        }
        const pdfBuffer = Buffer.from(pdfBase64, 'base64');
        const tempFile = path.join(os.tmpdir(), `print-${Date.now()}.pdf`);
        fs.writeFileSync(tempFile, pdfBuffer);
        console.log(`PDF saved to: ${tempFile}, size: ${pdfBuffer.length} bytes`);
        console.log(`Target printer: ${printer.name}`);
        try {
            if (os.platform() === 'win32') {
                const printerName = printer.name;
                // Try SumatraPDF first (truly silent)
                try {
                    // Use bundled SumatraPDF from tools folder
                    const sumatraPath = path.join(__dirname, '..', '..', 'tools', 'SumatraPDF-3.5.2-64.exe');
                    const sumatraCmd = `"${sumatraPath}" -print-to "${printerName}" -silent "${tempFile}"`;
                    console.log('Trying SumatraPDF...');
                    await exec(sumatraCmd, { timeout: 30000 });
                    console.log('SumatraPDF print success');
                    return { success: true, message: `PDF printed silently to ${printerName}` };
                }
                catch (e) {
                    console.log('SumatraPDF not available, using default app');
                }
                // Fallback: Use PowerShell with default printer swap  
                const escapedPrinter = printerName.replace(/'/g, "''");
                const escapedFile = tempFile.replace(/\\/g, '\\\\').replace(/'/g, "''");
                const psCmd = `$p='${escapedPrinter}'; $f='${escapedFile}'; $old=(Get-CimInstance Win32_Printer | Where-Object {$_.Default}).Name; $t=Get-CimInstance Win32_Printer | Where-Object {$_.Name -eq $p}; if($t){Invoke-CimMethod -InputObject $t -MethodName SetDefaultPrinter | Out-Null; Start-Process -FilePath $f -Verb Print -WindowStyle Hidden; Start-Sleep 3; if($old -and $old -ne $p){$r=Get-CimInstance Win32_Printer | Where-Object {$_.Name -eq $old}; if($r){Invoke-CimMethod -InputObject $r -MethodName SetDefaultPrinter | Out-Null}}; 'OK'}else{'NOTFOUND'}`;
                const { stdout } = await exec(`powershell -ExecutionPolicy Bypass -Command "${psCmd}"`, { timeout: 30000 });
                console.log('Print result:', stdout.trim());
                if (stdout.includes('OK')) {
                    return { success: true, message: `PDF printed to ${printerName}` };
                }
                else {
                    return { success: false, error: 'Printer not found: ' + stdout.trim() };
                }
            }
            else {
                await exec(`lp -d "${printer.name}" "${tempFile}"`);
                return { success: true, message: 'PDF printed' };
            }
        }
        catch (error) {
            console.error('PDF print error:', error.message);
            return { success: false, error: error.message };
        }
        finally {
            setTimeout(() => { try {
                fs.unlinkSync(tempFile);
            }
            catch { } }, 15000);
        }
    }
    async printText(text, printer) {
        const tempFile = path.join(os.tmpdir(), `print-${Date.now()}.txt`);
        fs.writeFileSync(tempFile, text);
        try {
            if (os.platform() === 'win32') {
                const escapedPrinter = printer.name.replace(/'/g, "''");
                const escapedFile = tempFile.replace(/'/g, "''");
                await exec(`powershell -Command "Get-Content '${escapedFile}' | Out-Printer -Name '${escapedPrinter}'"`);
            }
            else {
                await exec(`lp -d "${printer.name}" "${tempFile}"`);
            }
            console.log(`Print sent to ${printer.name}`);
            return { success: true, message: 'Text printed successfully' };
        }
        catch (error) {
            console.error('Print error:', error.message);
            return { success: false, error: error.message };
        }
        finally {
            setTimeout(() => { try {
                fs.unlinkSync(tempFile);
            }
            catch { } }, 2000);
        }
    }
    async printImage(imageBase64, printer, fontScale = 1) {
        console.log('Image printing to:', printer.name, 'with scale:', fontScale);
        try {
            // Decode base64 image
            const imageBuffer = Buffer.from(imageBase64, 'base64');
            console.log('Image size:', imageBuffer.length, 'bytes');
            // For thermal printers, convert image to ESC/POS bitmap
            if (this.isThermalPrinter(printer)) {
                return await this.escPosDriver.printImage(imageBuffer, printer, 80, fontScale);
            }
            else {
                // For regular printers, save as image file and print
                const tempFile = path.join(os.tmpdir(), `receipt-${Date.now()}.jpg`);
                fs.writeFileSync(tempFile, imageBuffer);
                try {
                    if (os.platform() === 'win32') {
                        // Use mspaint to print image on Windows
                        await exec(`mspaint /p "${tempFile}"`, { timeout: 30000 });
                    }
                    else {
                        await exec(`lp -d "${printer.name}" "${tempFile}"`);
                    }
                    return { success: true, message: 'Image printed successfully' };
                }
                finally {
                    setTimeout(() => { try {
                        fs.unlinkSync(tempFile);
                    }
                    catch { } }, 5000);
                }
            }
        }
        catch (error) {
            console.error('Image print error:', error.message);
            return { success: false, error: error.message };
        }
    }
    async printViaSystem(content, printer, ext) {
        const tempFile = path.join(os.tmpdir(), `print-${Date.now()}.${ext}`);
        fs.writeFileSync(tempFile, content);
        try {
            if (os.platform() === 'win32') {
                await exec(`start "" "${tempFile}"`);
            }
            else {
                await exec(`lp -d "${printer.name}" "${tempFile}"`);
            }
            return { success: true, message: 'Printed via system' };
        }
        finally {
            setTimeout(() => { try {
                fs.unlinkSync(tempFile);
            }
            catch { } }, 5000);
        }
    }
    isThermalPrinter(printer) {
        const keywords = ['thermal', 'receipt', 'pos', 'tm-', 'epson', 'star', 'tsp', 'escpos', 'bixolon'];
        const name = printer.name.toLowerCase();
        const driver = printer.driver.toLowerCase();
        return keywords.some(k => name.includes(k) || driver.includes(k));
    }
    async testPrint(printerName) {
        const testContent = `
<h1>Odoo Print Agent</h1>
<h2>TEST PRINT SUCCESSFUL</h2>
<hr>
<p><b>Printer Name:</b> ${printerName}</p>
<p><b>Date:</b> ${new Date().toLocaleString()}</p>
<p><b>Status:</b> OK</p>
<hr>
<p>If you see this, your print agent scaling and routing is working!</p>
        `;
        const printer = Array.from(this.printers.values()).find(p => p.name === printerName || p.id === printerName);
        if (!printer) {
            return { success: false, error: `Printer ${printerName} not found` };
        }
        return await this.printHtml(testContent, printer);
    }
    async openCashDrawer(printerName) {
        const printer = Array.from(this.printers.values()).find(p => p.name === printerName || p.id === printerName);
        if (!printer) {
            return { success: false, error: `Printer ${printerName} not found` };
        }
        return await this.escPosDriver.openCashDrawer(printer);
    }
}
exports.PrinterManager = PrinterManager;
