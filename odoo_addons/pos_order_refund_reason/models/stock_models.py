from odoo import models, fields, api

class StockPicking(models.Model):
    _inherit = 'stock.picking'

    def button_validate(self):
        result = super(StockPicking, self).button_validate()
        for picking in self:
            if picking.state == 'done':
                for move_line in picking.move_line_ids:
                    # Use refund reason from the move (which comes from POS order line)
                    if move_line.move_id.refund_reason:
                        # For returns/refunds, the location_dest_id is where stock is being returned to
                        quants = self.env['stock.quant'].search([
                            ('location_id', '=', move_line.location_dest_id.id),
                            ('product_id', '=', move_line.product_id.id),
                        ], limit=1, order='id desc')

                        if quants:
                            quants.write({'refund_reason': move_line.move_id.refund_reason})
                        else:
                            # If no quant exists yet, search for any quant with this product
                            quants = self.env['stock.quant'].search([
                                ('product_id', '=', move_line.product_id.id),
                                ('location_id', '=', move_line.location_dest_id.id),
                            ])
                            if quants:
                                quants.write({'refund_reason': move_line.move_id.refund_reason})
        return result

class StockMove(models.Model):
    _inherit = 'stock.move'

    refund_reason = fields.Selection([
        ('expired', 'Expired'),
        ('factory_damage', 'Factory Damage'),
        ('finished_good', 'Finished Good'),
        ('transport_damage', 'Transport Damage'),
    ], string='Refund Reason', copy=False,
       help="Reason for refund from POS order line")

    def _action_done(self, cancel_backorder=False):
        """Override to ensure refund reasons are propagated when moves are done"""
        result = super(StockMove, self)._action_done(cancel_backorder=cancel_backorder)

        # For each done move with refund reason, update the destination quants
        for move in self:
            if move.refund_reason and move.state == 'done':
                # Update quants in the destination location
                quants = self.env['stock.quant'].search([
                    ('product_id', '=', move.product_id.id),
                    ('location_id', '=', move.location_dest_id.id),
                ])
                if quants:
                    quants.write({'refund_reason': move.refund_reason})

        return result

class StockMoveLine(models.Model):
    _inherit = 'stock.move.line'

    refund_reason = fields.Selection(
        related='move_id.refund_reason',
        store=True,
        string='Refund Reason'
    )

class StockQuant(models.Model):
    _inherit = 'stock.quant'

    refund_reason = fields.Selection([
        ('expired', 'Expired'),
        ('factory_damage', 'Factory Damage'),
        ('finished_good', 'Finished Good'),
        ('transport_damage', 'Transport Damage'),
    ], string='Refund Reason', store=True, readonly=False, copy=False,
       help="Reason for refund if this stock came from a refunded POS order")
