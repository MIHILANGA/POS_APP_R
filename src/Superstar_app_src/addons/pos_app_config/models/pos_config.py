from odoo import models, fields


class PosConfig(models.Model):
    _inherit = 'pos.config'

    session_route_id = fields.Many2one(
        'res.route',
        string="Session Route",
    )