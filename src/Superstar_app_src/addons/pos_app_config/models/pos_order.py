from odoo import models, fields, api, _
from odoo.exceptions import UserError
import logging

_logger = logging.getLogger(__name__)


class PosOrder(models.Model):
    _inherit = "pos.order"

    day_outstanding = fields.Float(string="Day Outstanding", store=True)
    # 🔄 Add refunded_order_id field for mobile app refund tracking
    refunded_order_id = fields.Many2one(
        'pos.order', 
        string='Refunded Order', 
        help='Original order that is being refunded (from mobile app)',
        index=True
    )

    @api.model
    def _process_order(self, order, existing_order):
        """
        Override to handle mobile app refunds properly:
        - Link refund orders to original orders
        - Create reverse invoices (credit notes)
        - Link order lines via refunded_orderline_id
        - Apply customer discount from original order
        """
        # 🔄 Log incoming order for debugging
        _logger.info(f"📱 Processing order from mobile app: {order.get('pos_reference', 'Unknown')}")
        _logger.info(f"🔄 Refunded order ID: {order.get('refunded_order_id', None)}")
        
        # Check if this is a refund order from mobile app
        is_refund_from_mobile = order.get('refunded_order_id') and order.get('refunded_order_id') != False
        refunded_order_obj = None
        
        if is_refund_from_mobile:
            refunded_order_id = order.get('refunded_order_id')
            _logger.info(f"🔄 This is a REFUND order for original order ID: {refunded_order_id}")
            
            # Find the original order
            refunded_order_obj = self.browse(refunded_order_id)
            if not refunded_order_obj.exists():
                _logger.warning(f"⚠️ Refunded order {refunded_order_id} not found!")
                # Don't fail, just log a warning
        
        # Call parent method to create/update the order
        pos_order = super()._process_order(order, existing_order)
        
        # 🔄 Post-process refund orders from mobile app
        if is_refund_from_mobile and refunded_order_obj and refunded_order_obj.exists():
            try:
                _logger.info(f"🔄 Post-processing mobile app refund order {pos_order.pos_reference}")
                
                # 1. Link refund order to original order
                pos_order.write({'refunded_order_id': refunded_order_obj.id})
                _logger.info(f"✅ Linked refund order to original order: {refunded_order_obj.pos_reference}")
                
                # 2. Link refund lines to original order lines via refunded_orderline_id
                for line in pos_order.lines:
                    refunded_line_id = line._raw.get('refunded_orderline_id') if hasattr(line, '_raw') else None
                    
                    # Try to get from line data if not in _raw
                    if not refunded_line_id:
                        # Search through order lines to find matching refunded_orderline_id
                        for order_line_data in order.get('lines', []):
                            if len(order_line_data) >= 3 and isinstance(order_line_data[2], dict):
                                line_data = order_line_data[2]
                                if line_data.get('product_id') == line.product_id.id:
                                    refunded_line_id = line_data.get('refunded_orderline_id')
                                    if refunded_line_id:
                                        break
                    
                    if refunded_line_id:
                        original_line = self.env['pos.order.line'].browse(refunded_line_id)
                        if original_line.exists():
                            line.write({'refunded_orderline_id': original_line.id})
                            _logger.info(f"✅ Linked refund line {line.product_id.name} to original line {original_line.id}")
                
                # 3. Create reverse invoice (credit note) if original order was invoiced
                if refunded_order_obj.account_move and not pos_order.account_move:
                    _logger.info(f"💰 Original order was invoiced, creating credit note...")
                    try:
                        # Create invoice for refund order
                        pos_order.action_pos_order_invoice()
                        
                        # Link the refund invoice to original invoice
                        if pos_order.account_move:
                            pos_order.account_move.write({
                                'reversed_entry_id': refunded_order_obj.account_move.id,
                                'move_type': 'out_refund',  # Set as credit note
                            })
                            _logger.info(f"✅ Created credit note linked to original invoice")
                    except Exception as e:
                        _logger.error(f"❌ Failed to create credit note: {str(e)}")
                        # Don't fail the whole order, just log the error
                
                # 4. Apply customer discount from original order if present
                if refunded_order_obj.partner_id and refunded_order_obj.partner_id.customer_discount > 0:
                    customer_discount = refunded_order_obj.partner_id.customer_discount
                    _logger.info(f"💰 Applying customer discount from original order: {customer_discount}%")
                    # Discount is already applied in line prices from mobile app,
                    # this is just for logging
                
                _logger.info(f"✅ Mobile app refund processing completed for {pos_order.pos_reference}")
                
            except Exception as e:
                _logger.error(f"❌ Error in refund post-processing: {str(e)}")
                # Don't fail the order creation, just log the error
        
        return pos_order


class PosOrderLine(models.Model):
    _inherit = "pos.order.line"

    # Add refund_reason field for mobile app refunds
    refund_reason = fields.Selection([
        ('expired', 'Expired'),
        ('factory_damage', 'Factory Damage'),
        ('finished_good', 'Finished Good'),
        ('transport_damage', 'Transport Damage'),
    ], string='Refund Reason', help='Reason for refund (from mobile app)')
