{
    'name': 'POS Order Route Map',
    'version': '18.0.2.0.0',
    'summary': 'Show POS Orders Route & Customer Visits on Google Maps',
    'description': 'Advanced Geo Location Dashboard for POS orders, customer visits (Productive, Unproductive, Missed), and collections breakdown on Google Maps.',
    'category': 'Point of Sale',
    'author': 'CygnusOne',
    'maintainer': 'Miyuru Mihilanga',
    'website': 'https://cygnusonesl.com',
    'license': 'LGPL-3',
    'depends': [
        'point_of_sale',
        'pos_app_config',
    ],
    'data': [
        'security/ir.model.access.csv',
        'views/pos_order_route_map_views.xml',
        'views/res_config_settings_views.xml',
        'views/res_partner_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
}
