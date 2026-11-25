{
    'name': 'POS Order Refund Reason',
    'version': '18.0.1.0.0',
    'category': 'Point of Sale',
    'summary': 'Track refund reasons for POS orders and view in inventory',
    'author': 'CygnusOne',
    'depends': ['point_of_sale', 'stock'],
    'data': [
        'views/pos_order_views.xml',
        'views/stock_quant_views.xml',
    ],
    'installable': True,
    'application': False,
    'auto_install': False,
    'license': 'LGPL-3',
}
