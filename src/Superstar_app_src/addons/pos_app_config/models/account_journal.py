from odoo import models, fields


class AccountJournal(models.Model):
    _inherit = 'account.journal'


    is_allow_for_app = fields.Boolean(string='Allow for POS App')
    allowed_users = fields.Many2many('res.users', string='Allowed Users')

