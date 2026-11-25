# -*- coding: utf-8 -*-
import logging
from odoo import models, fields, api

_logger = logging.getLogger(__name__)

class PosOrder(models.Model):
    _inherit = 'pos.order'

    refund_type = fields.Selection([
        ('cash', 'Cash Refund'),
        ('item', 'Item Refund'),
        ('mixed', 'Mixed Refund'),
    ], string='Refund Type', compute='_compute_refund_type', store=True, index=True,
       help="Refund category of this POS order: Cash Refund, Item Refund, or Mixed Refund.")

    has_refund = fields.Boolean(
        string='Has Refund',
        compute='_compute_refund_type',
        store=True,
        help="Indicates whether the order contains refund items."
    )

    @api.depends('lines.refund_type', 'lines.qty')
    def _compute_refund_type(self):
        for order in self:
            refund_lines = order.lines.filtered(lambda l: l.refund_type or l.qty < 0)
            order.has_refund = bool(refund_lines)

            types = set(refund_lines.mapped('refund_type')) - {False, None}
            if not types:
                order.refund_type = False
            elif len(types) == 1:
                order.refund_type = list(types)[0]
            else:
                order.refund_type = 'mixed'

    @api.model
    def _get_invoice_lines_values(self, line_values, pos_order_line):
        values = super()._get_invoice_lines_values(line_values, pos_order_line)
        if pos_order_line:
            if hasattr(pos_order_line, 'refund_type') and pos_order_line.refund_type:
                values['refund_type'] = pos_order_line.refund_type
            elif pos_order_line.qty < 0:
                if pos_order_line.notice and '[CASH-REFUND]' in pos_order_line.notice:
                    values['refund_type'] = 'cash'
                elif pos_order_line.notice and '[ITEM-REFUND]' in pos_order_line.notice:
                    values['refund_type'] = 'item'
            if 'pos_order_line_id' in self.env['account.move.line']._fields:
                values['pos_order_line_id'] = pos_order_line.id
        return values


class PosOrderLine(models.Model):
    _inherit = 'pos.order.line'

    refund_type = fields.Selection([
        ('cash', 'Cash Refund'),
        ('item', 'Item Refund'),
    ], string='Refund Type', compute='_compute_refund_type', store=True, readonly=False, precompute=True, copy=False, index=True,
       help="Category of refund for this order line (Cash Refund or Item Refund).")

    @api.depends('notice', 'qty')
    def _compute_refund_type(self):
        for line in self:
            if line.refund_type:
                continue
            if line.notice and '[CASH-REFUND]' in line.notice:
                line.refund_type = 'cash'
            elif line.notice and '[ITEM-REFUND]' in line.notice:
                line.refund_type = 'item'
            elif not line.refund_type:
                line.refund_type = False

    @api.model
    def _load_pos_data_fields(self, config_id):
        fields = super()._load_pos_data_fields(config_id)
        if 'refund_type' not in fields:
            fields.append('refund_type')
        return fields
