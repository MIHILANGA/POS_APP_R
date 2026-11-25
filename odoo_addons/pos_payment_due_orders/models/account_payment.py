from odoo import models, fields, api, _
from odoo.exceptions import UserError
import logging

_logger = logging.getLogger(__name__)

class AccountPayment(models.Model):
    _inherit = 'account.payment'

    pos_due_order_ids = fields.Many2many(
        'pos.order', 'account_payment_pos_order_rel', 'payment_id', 'pos_order_id',
        string='POS Due Orders',
    )
    available_pos_due_order_ids = fields.Many2many(
        'pos.order', 'account_payment_available_pos_order_rel', 'payment_id', 'pos_order_id',
        string='Available POS Due Orders', compute='_compute_available_pos_due_orders',
    )
    total_pos_due_amount = fields.Monetary(
        string='Total Due Amount', compute='_compute_total_pos_due_amount',
        currency_field='currency_id', store=True,
    )

    @api.depends('partner_id', 'payment_type')
    def _compute_available_pos_due_orders(self):
        for pay in self:
            if pay.partner_id and pay.payment_type == 'inbound':
                pay.available_pos_due_order_ids = self.env['pos.order'].search([
                    ('partner_id', 'child_of', pay.partner_id.id),
                    ('state', 'in', ['paid', 'done', 'invoiced']),
                    ('account_move', '!=', False),
                    ('account_move.move_type', '=', 'out_invoice'),
                    ('account_move.payment_state', 'in', ['not_paid', 'partial']),
                    ('account_move.amount_residual', '>', 0),
                ])
            else:
                pay.available_pos_due_order_ids = self.env['pos.order']

    @api.depends('pos_due_order_ids.invoice_amount_residual')
    def _compute_total_pos_due_amount(self):
        for pay in self:
            pay.total_pos_due_amount = sum(
                o.invoice_amount_residual for o in pay.pos_due_order_ids if o.account_move
            )

    @api.onchange('pos_due_order_ids')
    def _onchange_pos_due_order_ids(self):
        total = sum(o.invoice_amount_residual for o in self.pos_due_order_ids if o.account_move)
        if total > 0:
            self.amount = total

    @api.onchange('partner_id', 'payment_type')
    def _onchange_partner_id_clear_pos_orders(self):
        self.pos_due_order_ids = self.env['pos.order']

    def action_post(self):
        """Override action_post to reconcile POS due orders after posting"""
        res = super().action_post()
        for payment in self:
            if payment.pos_due_order_ids:
                _logger.info(
                    "Payment %s posted with %s POS due orders to reconcile: %s",
                    payment.name,
                    len(payment.pos_due_order_ids),
                    payment.pos_due_order_ids.mapped('pos_reference')
                )
                if payment.state == 'posted':
                    payment._reconcile_pos_due_orders(payment)
                else:
                    _logger.warning("Payment %s not in posted state, cannot reconcile", payment.name)
        return res

    def write(self, vals):
        if self.env.context.get('_pos_reconciling'):
            return super().write(vals)
        res = super().with_context(_pos_reconciling=True).write(vals)
        # Support both old states (in_process, paid) and new state (posted) for compatibility
        if vals.get('state') in ('in_process', 'paid', 'posted'):
            for pay in self:
                if pay.pos_due_order_ids:
                    pay._reconcile_pos_due_orders(pay)
        return res

    def _reconcile_pos_due_orders(self, pay):
        if not pay.pos_due_order_ids:
            _logger.info("Payment %s has no POS due orders to reconcile", pay.name)
            return
        if not pay.move_id:
            _logger.warning("Payment %s has no move_id, cannot reconcile", pay.name)
            return
        
        _logger.info(
            "Starting reconciliation for payment %s with %s orders: %s",
            pay.name,
            len(pay.pos_due_order_ids),
            pay.pos_due_order_ids.mapped('pos_reference')
        )
        
        pay.env.flush_all()
        pay.move_id.invalidate_recordset(['line_ids', 'state'])
        if pay.move_id.state != 'posted':
            _logger.warning(
                "Payment move %s not posted (state=%s), cannot reconcile",
                pay.move_id.name,
                pay.move_id.state
            )
            return

        pay_lines = pay.move_id.line_ids.filtered(
            lambda l: l.account_id.account_type in ('asset_receivable', 'liability_payable')
            and not l.reconciled
        )
        if not pay_lines:
            _logger.warning(
                "No unreconciled receivable/payable lines found in payment move %s",
                pay.move_id.name
            )
            return
        
        _logger.info(
            "Found %s payment lines to reconcile with account %s",
            len(pay_lines),
            pay_lines[0].account_id.name
        )

        pay_account = pay_lines[0].account_id
        inv_lines = self.env['account.move.line']
        for order in pay.pos_due_order_ids:
            if not order.account_move:
                _logger.warning(
                    "POS order %s has no invoice, skipping",
                    order.pos_reference
                )
                continue
            order.account_move.invalidate_recordset(['line_ids', 'state'])
            if order.account_move.state != 'posted':
                _logger.warning(
                    "POS order %s invoice %s not posted (state=%s), skipping",
                    order.pos_reference,
                    order.account_move.name,
                    order.account_move.state
                )
                continue
            
            order_inv_lines = order.account_move.line_ids.filtered(
                lambda l: l.account_id.account_type == 'asset_receivable'
                and not l.reconciled and l.account_id == pay_account
            )
            if order_inv_lines:
                _logger.info(
                    "Found %s invoice lines for order %s (Invoice: %s, Residual: %s)",
                    len(order_inv_lines),
                    order.pos_reference,
                    order.account_move.name,
                    order.account_move.amount_residual
                )
                inv_lines |= order_inv_lines
            else:
                _logger.warning(
                    "No matching invoice lines for order %s (Invoice: %s, Account: %s)",
                    order.pos_reference,
                    order.account_move.name,
                    pay_account.name
                )

        if not inv_lines:
            _logger.warning(
                "No invoice lines found to reconcile for payment %s",
                pay.name
            )
            return
        
        _logger.info(
            "Reconciling %s payment lines with %s invoice lines for payment %s",
            len(pay_lines),
            len(inv_lines),
            pay.name
        )
        
        try:
            (pay_lines | inv_lines).reconcile()
            _logger.info(
                "✅ Successfully reconciled payment %s with POS orders: %s",
                pay.name,
                pay.pos_due_order_ids.mapped('pos_reference')
            )
        except Exception as e:
            _logger.error(
                "❌ Failed to reconcile payment %s: %s",
                pay.name,
                str(e)
            )
            raise UserError(_("Could not reconcile payment with POS invoices: %s") % e)
