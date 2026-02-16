from odoo import models, fields, api

class PosOrder(models.Model):
    _inherit = 'pos.order'

    has_refund_reasons = fields.Boolean(
        string='Has Refund Reasons',
        compute='_compute_has_refund_reasons',
        store=True
    )

    @api.depends('lines.refund_reason')
    def _compute_has_refund_reasons(self):
        for order in self:
            order.has_refund_reasons = any(line.refund_reason for line in order.lines)

    def _create_order_picking(self):
        result = super(PosOrder, self)._create_order_picking()
        # Propagate refund reasons from order lines to stock moves
        if self.picking_ids:
            for picking in self.picking_ids:
                for move in picking.move_ids:
                    # Find the corresponding POS order line
                    pos_line = self.lines.filtered(lambda l: l.product_id == move.product_id and abs(l.qty) == abs(move.product_uom_qty))
                    if pos_line and pos_line[0].refund_reason:
                        move.write({'refund_reason': pos_line[0].refund_reason})
        return result


class PosOrderLine(models.Model):
    _inherit = 'pos.order.line'

    refund_reason = fields.Selection([
        ('expired', 'Expired'),
        ('factory_damage', 'Factory Damage'),
        ('finished_good', 'Finished Good'),
        ('transport_damage', 'Transport Damage'),
    ], string='Refund Reason', copy=False,
       help="Reason for refunding this product")

    def _prepare_refund_data(self, refund_order, PosOrderLineLot):
        """Override to copy refund_reason to the refund order line"""
        res = super(PosOrderLine, self)._prepare_refund_data(refund_order, PosOrderLineLot)
        # Copy refund reason from original line to refund line
        if self.refund_reason:
            res['refund_reason'] = self.refund_reason
        return res

    def write(self, vals):
        """Override write to update stock moves and quants when refund_reason changes"""
        result = super(PosOrderLine, self).write(vals)

        # If refund_reason is being updated
        if 'refund_reason' in vals:
            for line in self:
                # Only process if order is confirmed and has pickings
                if line.order_id.state in ['paid', 'done', 'invoiced'] and line.order_id.picking_ids:
                    # Find stock moves related to this order line
                    for picking in line.order_id.picking_ids:
                        # Match stock move by product and quantity
                        stock_moves = picking.move_ids.filtered(
                            lambda m: m.product_id == line.product_id and abs(m.product_uom_qty) == abs(line.qty)
                        )

                        if stock_moves:
                            # Update stock move with new refund reason
                            stock_moves.write({'refund_reason': vals['refund_reason']})

                            # Update stock quants if picking is validated
                            if picking.state == 'done':
                                for move in stock_moves:
                                    # Find quants in the destination location
                                    quants = self.env['stock.quant'].search([
                                        ('product_id', '=', line.product_id.id),
                                        ('location_id', '=', move.location_dest_id.id),
                                    ])

                                    if quants:
                                        quants.write({'refund_reason': vals['refund_reason']})

        return result
