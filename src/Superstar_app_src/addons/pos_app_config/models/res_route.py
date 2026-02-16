from odoo import models, fields


class ResRoute(models.Model):
    _name = "res.route"
    _description = "res route model"


    name = fields.Char(string="Route name")