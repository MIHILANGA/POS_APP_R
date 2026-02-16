import { Component } from '@odoo/owl';

export class ProductCard extends Component {
    static template = 'point_of_sale.ProductCard';
    static props = {
        class: { String, optional: true },
        name: String,
        product: Object,
        productId: Number | String,
        price: String,
        color: { type: [Number, undefined], optional: true },
        imageUrl: [String, Boolean],
        productInfo: { Boolean, optional: true },
        onClick: { type: Function, optional: true },
        onProductInfoClick: { type: Function, optional: true },
        showWarning: { type: Boolean, optional: true },
        productCartQty: { type: [Number, undefined], optional: true },
        barcode: String | Boolean | undefined,
    };
    static defaultProps = {
        onClick: () => { console.log('Product clickedzzzzzzz'); },
        onProductInfoClick: () => { console.log('Product info clicked'); },
        class: '',
        showWarning: false,
    };

    get productQty() {
        console.log('Calculating product quantity:', this.props.productCartQty);
        return this.env.utils.formatProductQty(this.props.productCartQty ?? 0, false);
    }
}
