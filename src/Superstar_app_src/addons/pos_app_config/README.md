# POS App Config

A Point of Sale configuration addon for Odoo 18 that provides free issue management functionality and pos app configuration.

## Features

### Free Issue Management
- **Free Issue Rules**: Create and manage promotional rules for free product offers
- **Product Selection**: Configure multiple products for both qualifying purchases and free items
- **Quantity Management**: Set minimum purchase quantities and corresponding free quantities
- **Line-based Configuration**: Organize free issue rules into manageable lines
- **Bill Outstanding Writting**: Write bill outstanding in odoo by the billing time 
- **Session Route Assign**: Assign route to the session and get only route related customers to the app
- **Direct Payment Handelling**: Write cheque details etc in payment  


## Installation

1. Place the addon in your Odoo addons directory
2. Restart your Odoo server
3. Go to Apps menu and install "POS App Config"

## Usage

1. **Navigate to Free Issues**: Go to the Free Issue List menu
2. **Create New Campaign**: Click "Create" to add a new free issue campaign
3. **Configure Lines**: Add multiple lines with different product combinations
4. **Set Quantities**: Define qualifying quantities and corresponding free quantities
5. **Save and Activate**: Save your configuration to start using the promotion

## Technical Details

- **Odoo Version**: 18.0
- **Dependencies**: base, mail, point_of_sale, malindu_customizations, account
