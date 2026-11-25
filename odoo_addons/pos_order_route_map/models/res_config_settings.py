from odoo import models, fields

class ResConfigSettings(models.TransientModel):
    _inherit = 'res.config.settings'

    google_maps_api_key = fields.Char(
        string='Google Maps API Key',
        config_parameter='pos_order_route_map.google_maps_api_key',
        help="Google Maps API Key for the POS Order Route Map."
    )
