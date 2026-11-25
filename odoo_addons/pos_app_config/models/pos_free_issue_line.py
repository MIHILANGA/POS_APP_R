from odoo import models, fields


class PosFreeIssueLine(models.Model):
    _name = "pos.free.issue.line"
    _description = "Point of Sale Free Issue Line"

    name = fields.Char(string="Name", required=True)
    product_ids = fields.Many2many('product.product', 'free_issue_product_rel', 'line_id', 'product_id', string="Products")
    qualify_product_ids = fields.Many2many('product.product', 'free_issue_qualify_product_rel', 'line_id', 'qualify_product_id', string="Qualifying Products")
    quantity = fields.Integer(string="Quantity", required=True)
    free_quantity = fields.Integer(string="Free Quantity", required=True)
    pos_free_issue_id = fields.Many2one(comodel_name="pos.free.issue", string="Free Issue", required=True)