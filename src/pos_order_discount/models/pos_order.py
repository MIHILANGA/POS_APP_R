from odoo import models, fields, api


class PosOrder(models.Model):
    _inherit = 'pos.order'

    discount_type = fields.Selection([
        ('amount', 'Fixed Amount'),
        ('percentage', 'Percentage')
    ], string='Discount Type', default='percentage')

    discount_percentage = fields.Float(
        string='Discount %',
        digits=(16, 2),
        default=0.0,
        help='Discount percentage to apply to the order'
    )

    discount_amount = fields.Monetary(
        string='Discount Amount',
        currency_field='currency_id',
        help='Discount amount to apply to the order'
    )

    subtotal_before_discount = fields.Monetary(
        string='Subtotal',
        currency_field='currency_id'
    )

    @api.onchange('discount_type', 'discount_percentage', 'discount_amount')
    def _onchange_discount(self):
        """Update discount amount when type or percentage changes"""
        if self.discount_type == 'percentage' and self.discount_percentage:
            # Calculate subtotal from lines
            subtotal = sum(self.lines.mapped('price_subtotal_incl'))
            self.discount_amount = subtotal * (self.discount_percentage / 100.0)

        # Trigger price recomputation
        if self.lines:
            self._compute_prices()

    def _compute_prices(self):
        """Override to apply discount to amount_total"""
        # Call parent method to compute original totals
        super(PosOrder, self)._compute_prices()

        # Apply discount to each order
        for order in self:
            # Store the original total (before discount) as subtotal
            original_total = order.amount_total
            order.subtotal_before_discount = original_total

            # Calculate discount if needed
            if order.discount_type == 'percentage' and order.discount_percentage:
                discount = original_total * (order.discount_percentage / 100.0)
                order.discount_amount = discount
            elif order.discount_type == 'amount' and order.discount_amount:
                discount = order.discount_amount
            else:
                discount = 0.0

            # Apply the discount to amount_total by writing directly
            if discount > 0:
                new_total = original_total - discount
                new_difference = order.amount_paid - new_total

                # Use sudo to bypass readonly and write directly
                order.sudo().write({
                    'amount_total': new_total,
                    'amount_difference': new_difference,
                })

    def _prepare_refund_values(self, current_session):
        """Override to copy discount fields to refund order"""
        res = super(PosOrder, self)._prepare_refund_values(current_session)
        res.update({
            'discount_type': self.discount_type,
            'discount_percentage': self.discount_percentage,
            'discount_amount': self.discount_amount,
        })
        return res

    @api.model
    def _order_fields(self, ui_order):
        """Override to include discount fields when creating orders from POS UI"""
        res = super(PosOrder, self)._order_fields(ui_order)

        if ui_order.get('discount_type'):
            res['discount_type'] = ui_order['discount_type']
        if ui_order.get('discount_percentage'):
            res['discount_percentage'] = ui_order['discount_percentage']
        if ui_order.get('discount_amount'):
            res['discount_amount'] = ui_order['discount_amount']

        return res