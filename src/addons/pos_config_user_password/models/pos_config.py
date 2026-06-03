from odoo import models, fields

class PosConfig(models.Model):
    _inherit = 'pos.config'

    pos_app_user_password = fields.Char(string='POS App User Password', help='Password for the POS App user.')
