{
    'name': 'POS Order Discount',
    'version': '18.0.1.0.0',
    'category': 'Point of Sale',
    'summary': 'Add discount to POS orders with footer totals',
    'description': """
        Add discount functionality to POS orders
        - Shows subtotal, discount, and total in form footer
        - Simple and optimized
    """,
    'depends': ['point_of_sale'],
    'data': [
        'views/pos_order_views.xml',
    ],
    'installable': True,
    'application': False,
    'license': 'LGPL-3',
}