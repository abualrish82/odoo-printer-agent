# Odoo Thermal Printer Agent

Desktop application built with Electron to manage direct printing for Odoo Thermal Printers. This agent handles ESC/POS commands, hardware font scaling, and zero-delay cash drawer triggers.

## Key Features

- **Double-Height POS Text**: Crisp scaling without quality loss.
- **Zero-Delay Cash Drawer**: Appends drawer commands directly to the print stream.
- **Fast Multicopy**: Concatenates print data once for high-speed output.
- **Wide Compatibility**: Works with standard 80mm ESC/POS printers.

## Installation & Setup

1.  Clone the repository.
2.  Install dependencies: `npm install`.
3.  Pair with your Odoo Direct Print module using the pairing code.
4.  Run in development mode: `npm run dev`.

## Configuration

Settings are stored in `~/.odoo-print-agent/config.json`.
- **fontScale**: Controls the vertical text doubling (1x to 3x).
- **copies**: Default number of copies for each print job.
- **pollInterval**: How often to check Odoo for new jobs (now tuned to 2 seconds).

## License

MIT
