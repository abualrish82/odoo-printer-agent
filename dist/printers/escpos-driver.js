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
exports.EscPosDriver = void 0;
const node_html_parser_1 = require("node-html-parser");
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const util_1 = require("util");
const child_process_1 = require("child_process");
const exec = (0, util_1.promisify)(child_process_1.exec);
class EscPosDriver {
    async print(html, printer, fontScale = 1) {
        try {
            console.log('ESC/POS printing to:', printer.name, 'with scale:', fontScale);
            const commands = this.htmlToEscPos(html, fontScale);
            const escPosData = this.commandsToBuffer(commands);
            console.log('Generated ESC/POS data:', escPosData.length, 'bytes');
            return await this.sendToPrinter(escPosData, printer);
        }
        catch (error) {
            console.error('ESC/POS printing failed:', error.message);
            return { success: false, error: error.message };
        }
    }
    async sendToPrinter(data, printer) {
        const tempFile = path.join(os.tmpdir(), `receipt-${Date.now()}.bin`);
        fs.writeFileSync(tempFile, data);
        try {
            if (os.platform() === 'win32') {
                // Method 1: Use PowerShell Out-Printer with raw data
                const printerName = printer.name.replace(/'/g, "''");
                // Create a simple PowerShell script that uses .NET to send raw data
                const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.IO;

public class RawPrinterHelper {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    public class DOCINFOA {
        [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
    }

    [DllImport("winspool.Drv", EntryPoint = "OpenPrinterA", CharSet = CharSet.Ansi)]
    public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);

    [DllImport("winspool.Drv", EntryPoint = "ClosePrinter")]
    public static extern bool ClosePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterA", CharSet = CharSet.Ansi)]
    public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

    [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter")]
    public static extern bool EndDocPrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter")]
    public static extern bool StartPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter")]
    public static extern bool EndPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "WritePrinter")]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

    public static bool SendBytesToPrinter(string szPrinterName, IntPtr pBytes, Int32 dwCount) {
        IntPtr hPrinter;
        DOCINFOA di = new DOCINFOA();
        di.pDocName = "RAW Document";
        di.pDataType = "RAW";
        
        if (!OpenPrinter(szPrinterName.Normalize(), out hPrinter, IntPtr.Zero)) return false;
        if (!StartDocPrinter(hPrinter, 1, di)) { ClosePrinter(hPrinter); return false; }
        if (!StartPagePrinter(hPrinter)) { EndDocPrinter(hPrinter); ClosePrinter(hPrinter); return false; }
        
        int written = 0;
        bool success = WritePrinter(hPrinter, pBytes, dwCount, out written);
        
        EndPagePrinter(hPrinter);
        EndDocPrinter(hPrinter);
        ClosePrinter(hPrinter);
        return success;
    }

    public static bool SendFileToPrinter(string szPrinterName, string szFileName) {
        byte[] bytes = File.ReadAllBytes(szFileName);
        IntPtr pUnmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
        Marshal.Copy(bytes, 0, pUnmanagedBytes, bytes.Length);
        bool success = SendBytesToPrinter(szPrinterName, pUnmanagedBytes, bytes.Length);
        Marshal.FreeCoTaskMem(pUnmanagedBytes);
        return success;
    }
}
"@ -ErrorAction Stop

[RawPrinterHelper]::SendFileToPrinter('${printerName}', '${tempFile.replace(/\\/g, '\\\\')}')
`;
                // Save script to temp file and execute
                const scriptFile = path.join(os.tmpdir(), `print-${Date.now()}.ps1`);
                fs.writeFileSync(scriptFile, psScript);
                try {
                    const { stdout } = await exec(`powershell -ExecutionPolicy Bypass -File "${scriptFile}"`, { timeout: 30000 });
                    console.log('PowerShell result:', stdout.trim());
                    if (stdout.trim() === 'True') {
                        return { success: true, message: 'Receipt printed successfully' };
                    }
                    else {
                        return { success: false, error: 'Failed to send to printer' };
                    }
                }
                finally {
                    setTimeout(() => { try {
                        fs.unlinkSync(scriptFile);
                    }
                    catch { } }, 5000);
                }
            }
            else {
                // Linux/Mac: use lp command with raw option
                await exec(`lp -d "${printer.name}" -o raw "${tempFile}"`);
                return { success: true, message: 'Receipt printed' };
            }
        }
        catch (error) {
            console.error('Print send failed:', error.message);
            return { success: false, error: error.message };
        }
        finally {
            setTimeout(() => { try {
                fs.unlinkSync(tempFile);
            }
            catch { } }, 5000);
        }
    }
    async printRaw(commands, printer) {
        const buffer = Buffer.from(commands, 'binary');
        return await this.sendToPrinter(buffer, printer);
    }
    async openCashDrawer(printer) {
        const cmd = Buffer.from([0x1B, 0x70, 0x00, 0x19, 0xFA]);
        return await this.sendToPrinter(cmd, printer);
    }
    async printImage(imageBuffer, printer, paperWidth = 80, fontScale = 1) {
        try {
            console.log('Converting image to ESC/POS bitmap with scale:', fontScale);
            // Convert JPEG to bitmap data for thermal printer
            const escPosData = await this.imageToEscPos(imageBuffer, paperWidth, fontScale);
            console.log('ESC/POS bitmap data:', escPosData.length, 'bytes');
            return await this.sendToPrinter(escPosData, printer);
        }
        catch (error) {
            console.error('Image to ESC/POS failed:', error.message);
            return { success: false, error: error.message };
        }
    }
    async imageToEscPos(imageBuffer, paperWidth, fontScale = 1) {
        // For 80mm paper, print width is typically 576 dots (72 dots/mm * 8mm margin each side = 512, but 576 is standard)
        // For 58mm paper, print width is typically 384 dots
        const maxWidthDots = paperWidth === 58 ? 384 : 576;
        // Use Jimp for image processing (pure JS, no native dependencies)
        let Jimp;
        try {
            // Dynamic import for jimp v1.0+ which is ESM only
            const jimpLib = await import('jimp');
            Jimp = jimpLib.Jimp;
            // Attach top-level export to Jimp for later use
            Jimp.intToRGBA = jimpLib.intToRGBA;
        }
        catch (e) {
            // If Jimp not available, use simple method
            console.log('Jimp load failed:', e.message);
            return this.simpleImageSend(imageBuffer, maxWidthDots);
        }
        const image = await Jimp.read(imageBuffer);
        console.log(`Image original: ${image.bitmap.width}x${image.bitmap.height}, fontScale=${fontScale}`);
        
        // Resize to fit paper width only (no shrinking for scaling)
        if (image.bitmap.width > maxWidthDots) {
            image.resize({ w: maxWidthDots });
        }
        
        // Convert to grayscale and apply threshold for B&W
        image.greyscale().contrast(0.2);
        const width = image.bitmap.width;
        const height = image.bitmap.height;
        
        // Double-Height POS Text: repeat each row to make text taller/bolder.
        // Scale mapping (reduced to avoid overly tall receipts):
        // fontScale 1 → 1.0x height (normal)
        // fontScale 2 → 1.5x height  
        // fontScale 3 → 2.0x height
        let heightMultiplier = 1.0;
        if (fontScale >= 3) {
            heightMultiplier = 2.0;
        } else if (fontScale === 2) {
            heightMultiplier = 1.5;
        }
        const outHeight = Math.round(height * heightMultiplier);
        console.log(`Output: ${width}x${outHeight} dots (${heightMultiplier}x height)`);
        
        // ESC/POS bitmap format
        const chunks = [];
        chunks.push(Buffer.from([0x1B, 0x40])); // ESC @ - Initialize
        chunks.push(Buffer.from([0x1B, 0x33, 0x00])); // ESC 3 0 - Zero line spacing
        
        // Process image in 24-dot high strips (output coordinates)
        const bytesPerRow = Math.ceil(width / 8);
        for (let outY = 0; outY < outHeight; outY += 24) {
            const stripHeight = Math.min(24, outHeight - outY);
            chunks.push(Buffer.from([0x1D, 0x76, 0x30, 0x00])); // GS v 0 normal
            chunks.push(Buffer.from([bytesPerRow & 0xFF, (bytesPerRow >> 8) & 0xFF]));
            chunks.push(Buffer.from([stripHeight & 0xFF, (stripHeight >> 8) & 0xFF]));
            
            for (let row = 0; row < stripHeight; row++) {
                // Map output row back to source row (integer division for row-repeat)
                const srcY = Math.floor((outY + row) / heightMultiplier);
                for (let byteX = 0; byteX < bytesPerRow; byteX++) {
                    let byte = 0;
                    for (let bit = 0; bit < 8; bit++) {
                        const x = byteX * 8 + bit;
                        if (x < width && srcY < height) {
                            const color = Jimp.intToRGBA(image.getPixelColor(x, srcY));
                            if (color.r < 128) {
                                byte |= (0x80 >> bit);
                            }
                        }
                    }
                    chunks.push(Buffer.from([byte]));
                }
            }
        }
        chunks.push(Buffer.from([0x1B, 0x32])); // ESC 2 - Reset line spacing
        chunks.push(Buffer.from([0x0A, 0x0A, 0x0A])); // Feed
        chunks.push(Buffer.from([0x1D, 0x56, 0x00])); // GS V 0 - Full cut
        return Buffer.concat(chunks);
    }
    simpleImageSend(imageBuffer, maxWidth) {
        // Simple fallback - just send init, some text, and cut
        const chunks = [];
        chunks.push(Buffer.from([0x1B, 0x40])); // ESC @
        chunks.push(Buffer.from('Receipt Image\n', 'utf8'));
        chunks.push(Buffer.from('(Install jimp for image printing)\n', 'utf8'));
        chunks.push(Buffer.from([0x0A, 0x0A, 0x0A]));
        chunks.push(Buffer.from([0x1D, 0x56, 0x00]));
        return Buffer.concat(chunks);
    }
    htmlToEscPos(html, fontScale = 1) {
        const commands = [];
        try {
            const root = (0, node_html_parser_1.parse)(html);
            commands.push({ type: 'init' });
            if (fontScale > 1) {
                commands.push({ type: 'size', width: fontScale, height: fontScale });
            }
            this.parseNode(root, commands, fontScale);
            commands.push({ type: 'feed', lines: 3 });
            commands.push({ type: 'cut' });
        }
        catch (error) {
            console.error('HTML parsing error:', error);
            commands.push({ type: 'init' });
            if (fontScale > 1) {
                commands.push({ type: 'size', width: fontScale, height: fontScale });
            }
            commands.push({ type: 'text', value: html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() });
            commands.push({ type: 'feed', lines: 3 });
            commands.push({ type: 'cut' });
        }
        return commands;
    }
    parseNode(node, commands, globalScale = 1) {
        if (!node)
            return;
        if (node.nodeType === 3) {
            const text = node.text?.trim();
            if (text) {
                commands.push({ type: 'text', value: text });
            }
            return;
        }
        
        // Parse CSS inline style for custom font sizes (e.g. font-size: 24px)
        let customSizeApplied = false;
        if (node.attributes && node.attributes.style) {
            const style = node.attributes.style.toLowerCase();
            const match = style.match(/font-size:\s*([\d.]+)(px|pt|em|rem)/);
            if (match) {
                const val = parseFloat(match[1]);
                const unit = match[2];
                let w = 1, h = 1;
                
                // Map CSS sizing to thermal printer scaling (max 3x for readability)
                if (unit === 'px' && val >= 36) { w = 3; h = 3; }
                else if (unit === 'px' && val >= 20) { w = 2; h = 2; }
                else if (unit === 'pt' && val >= 24) { w = 3; h = 3; }
                else if (unit === 'pt' && val >= 14) { w = 2; h = 2; }
                else if ((unit === 'em' || unit === 'rem') && val >= 2.0) { w = 3; h = 3; }
                else if ((unit === 'em' || unit === 'rem') && val >= 1.4) { w = 2; h = 2; }
                
                if (w > 1) {
                    customSizeApplied = true;
                    commands.push({ type: 'size', width: w, height: h });
                }
            }
        }

        const tag = node.tagName?.toLowerCase();
        switch (tag) {
            case 'h1':
            case 'h2':
            case 'h3':
                commands.push({ type: 'style', value: 'bold', enabled: true });
                commands.push({ type: 'align', value: 'center' });
                if (tag === 'h1') {
                    const s = Math.max(2, globalScale);
                    commands.push({ type: 'size', width: s, height: s });
                }
                this.parseChildren(node, commands, globalScale);
                commands.push({ type: 'size', width: globalScale, height: globalScale });
                commands.push({ type: 'style', value: 'bold', enabled: false });
                commands.push({ type: 'align', value: 'left' });
                commands.push({ type: 'feed', lines: 1 });
                break;
            case 'b':
            case 'strong':
                commands.push({ type: 'style', value: 'bold', enabled: true });
                this.parseChildren(node, commands, globalScale);
                commands.push({ type: 'style', value: 'bold', enabled: false });
                break;
            case 'br':
                commands.push({ type: 'feed', lines: 1 });
                break;
            case 'hr':
                commands.push({ type: 'text', value: '--------------------------------' });
                commands.push({ type: 'feed', lines: 1 });
                break;
            case 'p':
            case 'div':
                this.parseChildren(node, commands, globalScale);
                commands.push({ type: 'feed', lines: 1 });
                break;
            case 'table':
                this.parseTable(node, commands);
                break;
            default:
                this.parseChildren(node, commands, globalScale);
                break;
        }

        // Reset to normal font-size if custom styling was applied
        if (customSizeApplied) {
            commands.push({ type: 'size', width: globalScale, height: globalScale });
        }
    }
    parseChildren(node, commands, globalScale = 1) {
        if (node.childNodes) {
            for (const child of node.childNodes) {
                this.parseNode(child, commands, globalScale);
            }
        }
    }
    parseTable(node, commands) {
        const rows = node.querySelectorAll?.('tr') || [];
        for (const row of rows) {
            const cells = row.querySelectorAll?.('td, th') || [];
            const cellTexts = [];
            for (const cell of cells) {
                cellTexts.push(cell.text?.trim() || '');
            }
            if (cellTexts.length === 2) {
                const left = cellTexts[0];
                const right = cellTexts[1];
                const lineWidth = 42;
                const spacing = Math.max(1, lineWidth - left.length - right.length);
                commands.push({ type: 'text', value: left + ' '.repeat(spacing) + right });
            }
            else if (cellTexts.length > 0) {
                commands.push({ type: 'text', value: cellTexts.join('  ') });
            }
            commands.push({ type: 'feed', lines: 1 });
        }
    }
    commandsToBuffer(commands) {
        const chunks = [];
        for (const cmd of commands) {
            switch (cmd.type) {
                case 'init':
                    chunks.push(Buffer.from([0x1B, 0x40]));
                    break;
                case 'text':
                    if (cmd.value)
                        chunks.push(Buffer.from(cmd.value, 'utf8'));
                    break;
                case 'feed':
                    for (let i = 0; i < (cmd.lines || 1); i++) {
                        chunks.push(Buffer.from([0x0A]));
                    }
                    break;
                case 'align':
                    if (cmd.value === 'center')
                        chunks.push(Buffer.from([0x1B, 0x61, 0x01]));
                    else if (cmd.value === 'right')
                        chunks.push(Buffer.from([0x1B, 0x61, 0x02]));
                    else
                        chunks.push(Buffer.from([0x1B, 0x61, 0x00]));
                    break;
                case 'style':
                    if (cmd.value === 'bold') {
                        chunks.push(Buffer.from([0x1B, 0x45, cmd.enabled ? 1 : 0]));
                    }
                    else if (cmd.value === 'underline') {
                        chunks.push(Buffer.from([0x1B, 0x2D, cmd.enabled ? 1 : 0]));
                    }
                    break;
                case 'size':
                    const w = (cmd.width || 1) - 1;
                    const h = (cmd.height || 1) - 1;
                    chunks.push(Buffer.from([0x1D, 0x21, (w << 4) | h]));
                    break;
                case 'cut':
                    chunks.push(Buffer.from([0x1D, 0x56, 0x00]));
                    break;
                case 'drawer':
                    chunks.push(Buffer.from([0x1B, 0x70, 0x00, 0x19, 0xFA]));
                    break;
            }
        }
        return Buffer.concat(chunks);
    }
}
exports.EscPosDriver = EscPosDriver;
