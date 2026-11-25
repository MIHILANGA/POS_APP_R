# -*- coding: utf-8 -*-
{
    'name': 'POS Mobile Feature Config',
    'version': '18.0.1.0.0',
    'summary': 'Configure feature access and visibility for POS Mobile App',
    'author': 'sandy',
    'license': 'LGPL-3',
    'category': 'Point of Sale',
    'depends': [
        'base',
        'point_of_sale',
    ],
    'data': [
        'views/pos_config_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
}
