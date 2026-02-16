from odoo import models, fields, api

class PosPayment(models.Model):
    _inherit = 'pos.payment'

    cheque_number = fields.Char(string='Cheque Number',help='Cheque number for this payment')
    cheque_date = fields.Date(string='Cheque Date',help='Date on the cheque')
    cheque_image = fields.Binary(string='Cheque Image',help='Image of the cheque')
