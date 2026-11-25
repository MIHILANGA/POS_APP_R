# -*- coding: utf-8 -*-
import logging
from odoo import models, fields, api

_logger = logging.getLogger(__name__)

class AccountMove(models.Model):
    _inherit = 'account.move'

    refund_type = fields.Selection([
        ('cash', 'Cash Refund'),
        ('item', 'Item Refund'),
        ('mixed', 'Mixed Refund'),
    ], string='Refund Type', compute='_compute_refund_type', store=True, index=True,
       help="Refund type of this invoice: Cash Refund, Item Refund, or Mixed Refund.")

    has_refund = fields.Boolean(
        string='Has Refund',
        compute='_compute_refund_type',
        store=True,
        index=True,
        help="Indicates whether this invoice contains refund lines."
    )

    @api.depends('invoice_line_ids.refund_type', 'invoice_line_ids.quantity')
    def _compute_refund_type(self):
        for move in self:
            refund_lines = move.invoice_line_ids.filtered(lambda l: l.refund_type or (l.quantity and l.quantity < 0))
            move.has_refund = bool(refund_lines)
            types = set(refund_lines.mapped('refund_type')) - {False, None}
            if not types:
                move.refund_type = False
            elif len(types) == 1:
                move.refund_type = list(types)[0]
            else:
                move.refund_type = 'mixed'


class AccountMoveLine(models.Model):
    _inherit = 'account.move.line'

    refund_type = fields.Selection([
        ('cash', 'Cash Refund'),
        ('item', 'Item Refund'),
    ], string='Refund Type', compute='_compute_refund_type', store=True, readonly=False, precompute=True, copy=False, index=True,
       help="Category of refund for this invoice line (Cash Refund or Item Refund).")

    pos_order_line_id = fields.Many2one(
        'pos.order.line',
        string='POS Order Line',
        copy=False,
        index=True,
        help="Linked POS order line from which this invoice line was created."
    )

    @api.depends('move_id.pos_order_ids', 'product_id', 'quantity', 'pos_order_line_id')
    def _compute_refund_type(self):
        for line in self:
            if line.refund_type:
                continue
            if line.pos_order_line_id and line.pos_order_line_id.refund_type:
                line.refund_type = line.pos_order_line_id.refund_type
                continue
            if line.name and '[CASH-REFUND]' in line.name:
                line.refund_type = 'cash'
                continue
            elif line.name and '[ITEM-REFUND]' in line.name:
                line.refund_type = 'item'
                continue
            if line.quantity and line.quantity < 0 and line.move_id and line.move_id.pos_order_ids:
                matching_lines = line.move_id.pos_order_ids.lines.filtered(
                    lambda pol: pol.product_id == line.product_id and pol.refund_type
                )
                if matching_lines:
                    line.refund_type = matching_lines[0].refund_type
                    continue
            if not line.refund_type:
                line.refund_type = False
