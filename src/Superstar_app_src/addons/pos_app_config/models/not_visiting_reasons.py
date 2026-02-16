from odoo import models, fields


class NotVisitingReasons(models.Model):
    _name = "not.visiting.reasons"
    _description = "Not Visiting Reasons"

    name = fields.Char(string="Reason", required=True)
    