from odoo import models, fields


class AccountPayment(models.Model):
    _inherit = 'account.payment'

    ref = fields.Char(string='Reference')
    check_no = fields.Char(string='Check No.')
    check_date = fields.Date(string='Check Date')
    bank = fields.Char(string='Bank')
    check_image = fields.Binary(string='Check Image', help='Upload an image of the payment check')
