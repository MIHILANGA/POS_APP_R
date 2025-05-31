/** @odoo-module **/

// free_issue.js
import { Dialog } from "@web/core/dialog/dialog";
import { usePos } from "@point_of_sale/app/store/pos_hook";
import { Component, useState } from "@odoo/owl";
import { ProductCard } from "@point_of_sale/app/generic_components/product_card/product_card";

export class FreeIssuePopup extends Component {
    static template = "pos_free_issue.FreeIssuePopup";
    static components = { Dialog, ProductCard };

    static props = {
        promotions: { type: Array },
        qualifyingItems: { type: Array },
        nonQualifyingItems: { type: Array },
        errorMessage: { type: String, optional: true },
        close: { type: Function },
        confirm: { type: Function, optional: true },
    };

    setup() {
        this.pos = usePos();
        this.state = useState({
            selectedItems: {},
            groupFreeQuantities: {},
            selectedPromotionId: null,
            filteredQualifyingItems: []
        });
        
        // Set default value for promotion if available
        if (this.props.promotions && this.props.promotions.length > 0) {
            this.state.selectedPromotionId = this.props.promotions[0].id;
            this.filterItemsByPromotion(this.props.promotions[0].id);
        }
        
        this.initializeGroupQuantities();
    }

    initializeGroupQuantities() {
        const groups = this.getGroupedByRuleDescription();
        for (const group of groups) {
            if (group.items.length > 0) {
                const firstItem = group.items[0];
                this.state.groupFreeQuantities[group.ruleDescription] = 1;
                this.state.selectedItems[group.ruleDescription] = null;
            }
        }
    }

    closePopup() {
        this.props.close();
    }

    hasQualifyingItems() {
        return this.state.filteredQualifyingItems && this.state.filteredQualifyingItems.length > 0;
    }

    hasNonQualifyingItems() {
        return this.props.nonQualifyingItems && this.props.nonQualifyingItems.length > 0;
    }

    hasErrorMessage() {
        return this.props.errorMessage && this.props.errorMessage !== "";
    }
    
    handlePromotionChange(event) {
        const promotionId = parseInt(event.target.value);
        this.state.selectedPromotionId = promotionId;
        this.filterItemsByPromotion(promotionId);
        
        // Reset selections when changing promotions
        this.state.selectedItems = {};
        this.initializeGroupQuantities();
    }
    
    filterItemsByPromotion(promotionId) {
        if (!promotionId || !this.props.qualifyingItems) {
            this.state.filteredQualifyingItems = [];
            return;
        }
        
        // Find the selected promotion
        const selectedPromotion = this.props.promotions.find(p => p.id === promotionId);
        if (!selectedPromotion) {
            this.state.filteredQualifyingItems = [];
            return;
        }
        
        // Filter qualifying items that belong to the selected promotion's rules
        this.state.filteredQualifyingItems = this.props.qualifyingItems.filter(item => {
            // Check if the item's rule belongs to the selected promotion
            return item.promotionId === promotionId;
        });
    }

    getGroupedByRuleDescription() {
        if (!this.hasQualifyingItems()) return [];

        const groupedByRule = {};
        for (const item of this.state.filteredQualifyingItems) {
            const ruleDesc = item.description || "General Promotion";
            if (!groupedByRule[ruleDesc]) {
                groupedByRule[ruleDesc] = {
                    ruleDescription: ruleDesc,
                    items: []
                };
            }
            groupedByRule[ruleDesc].items.push(item);
        }
        return Object.values(groupedByRule);
    }

    isItemSelected(item) {
        const group = item.description || "General Promotion";
        const selectedItem = this.state.selectedItems[group];
        return selectedItem && selectedItem.productId === item.productId;
    }

    toggleItemSelection(item, group) {
        const groupName = group.ruleDescription;
        const currentSelection = this.state.selectedItems[groupName];
    
        if (currentSelection && currentSelection.productId === item.productId) {
            this.state.selectedItems[groupName] = null;
        } else {
            this.state.selectedItems[groupName] = {
                productId: item.productId,
                productName: item.productName,
                quantity: item.freeQty,
                freeQty: item.freeQty,
                product: item.product,
                promotionId: item.promotionId
            };
        }
    }
    
    canApplyFreeItems() {
        for (const groupName in this.state.selectedItems) {
            if (this.state.selectedItems[groupName]) return true;
        }
        return false;
    }

    applyFreeItems() {
        let allSelectedItems = [];
        for (const groupName in this.state.selectedItems) {
            const selectedItem = this.state.selectedItems[groupName];
            if (selectedItem) {
                allSelectedItems.push(selectedItem);
            }
        }
    
        const currentOrder = this.pos.get_order();
    
        for (const item of allSelectedItems) {
            try {
                const product = item.product;
                const orderlineModel = this.pos.models["pos.order.line"];
                if (orderlineModel && typeof orderlineModel.create === 'function') {
                    orderlineModel.create({
                        product_id: product,
                        order_id: currentOrder,
                        qty: item.quantity,
                        price_unit: 0,
                        promotion_id: item.promotionId,
                        is_free_item: true
                    });
                }
            } catch (error) {
                console.error("Error adding free product:", error);
            }
        }
    
        this.props.close();
    }
}