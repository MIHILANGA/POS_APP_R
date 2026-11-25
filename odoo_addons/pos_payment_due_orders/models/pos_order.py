from odoo import models, fields, api

class PosOrder(models.Model):
    _inherit = 'pos.order'

    invoice_payment_state = fields.Selection([
        ('not_paid', 'Not Paid'), ('in_payment', 'In Payment'), ('paid', 'Paid'),
        ('partial', 'Partially Paid'), ('reversed', 'Reversed'),
        ('invoicing_legacy', 'Invoicing App Legacy'),
    ], string='Invoice Payment Status', compute='_compute_invoice_fields', store=True)

    invoice_amount_residual = fields.Monetary(
        string='Invoice Due Amount', compute='_compute_invoice_fields',
        currency_field='currency_id', store=True,
    )

    @api.depends('account_move.payment_state', 'account_move.amount_residual')
    def _compute_invoice_fields(self):
        for order in self:
            move = order.account_move
            order.invoice_payment_state = move.payment_state if move else False
            order.invoice_amount_residual = move.amount_residual if move else 0.0
