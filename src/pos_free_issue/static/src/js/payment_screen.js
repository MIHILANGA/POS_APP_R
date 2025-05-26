/** @odoo-module */

// payment_screen.js
import { PaymentScreen } from "@point_of_sale/app/screens/payment_screen/payment_screen";
import { useService } from "@web/core/utils/hooks";
import { patch } from "@web/core/utils/patch";
import { _t } from "@web/core/l10n/translation";
import { FreeIssuePopup } from "./free_issue";
import { usePos } from "@point_of_sale/app/store/pos_hook";
import { floatIsZero } from "@web/core/utils/numbers";
import { useState } from "@odoo/owl";

patch(PaymentScreen.prototype, {
  setup() {
    this.pos = usePos();
    super.setup();
    this.orm = useService("orm");
    this.posService = useService("pos");
    this.dialog = useService("dialog");
    
    // Add local state to track loading status
    this.state = useState({
      isLoadingFreeIssue: false
    });
  },

  async freeIssueButton() {
    try {
      // Set loading state to true
      this.state.isLoadingFreeIssue = true;
      
      // Fetch active promotions
      const promotions = await this.orm.searchRead(
        "free.issue",
        [["active", "=", true]],
        ["name", "line_ids", "start_date", "end_date"]
      );
      
      if (!promotions.length) {
        this.state.isLoadingFreeIssue = false;
        return this.showPopup("ErrorPopup", {
          title: _t("No Promotions Available"),
          body: _t("No active free issue promotions available")
        });
      }

      // For each promotion, fetch its rules
      const allRules = [];
      for (const promotion of promotions) {
        if (!promotion.line_ids.length) continue;
        
        const rules = await this.orm.read("free.issue.line", promotion.line_ids, [
          "product_ids",
          "description",
          "min_quantity",
          "free_quantity",
        ]);
        
        // Add the promotion ID to each rule for reference
        rules.forEach(rule => {
          rule.promotionId = promotion.id;
          rule.promotionName = promotion.name;
        });
        
        allRules.push(...rules);
      }

      if (!allRules.length) {
        this.state.isLoadingFreeIssue = false;
        return this.showPopup("ErrorPopup", {
          title: _t("No Rules Available"),
          body: _t("No rules defined for active promotions")
        });
      }

      const order = this.pos.get_order();
      if (!order) {
        this.state.isLoadingFreeIssue = false;
        return this.showPopup("ErrorPopup", {
          title: _t("No Order"),
          body: _t("No active order found")
        });
      }

      // Process order lines to find qualifying items
      const ruleQuantities = {},
        qualifyingItems = [],
        nonQualifyingItems = [];
      
      for (const line of order.get_orderlines()) {
        const product = line.get_product(),
          qty = line.get_quantity();
        
        // Skip already applied free items
        if (line.is_free_item) continue;
        
        for (const rule of allRules) {
          if (rule.product_ids.includes(product.id)) {
            const ruleId = rule.id;
            ruleQuantities[ruleId] ??= {
              totalQty: 0,
              minQty: rule.min_quantity,
              freeQty: rule.free_quantity,
              description: rule.description || "",
              products: {},
              promotionId: rule.promotionId,
              promotionName: rule.promotionName
            };
            ruleQuantities[ruleId].totalQty += qty;
            ruleQuantities[ruleId].products[product.id] = {
              product,
              quantity:
                (ruleQuantities[ruleId].products[product.id]?.quantity || 0) +
                qty,
            };
          }
        }
      }

      // Calculate qualifying items for each rule
      for (const [ruleId, ruleData] of Object.entries(ruleQuantities)) {
        if (ruleData.totalQty >= ruleData.minQty) {
          const totalFree =
            Math.floor(ruleData.totalQty / ruleData.minQty) * ruleData.freeQty;
          
          for (const [productId, data] of Object.entries(ruleData.products)) {
            qualifyingItems.push({
              productId: parseInt(productId),
              productName: data.product.display_name,
              ordered: data.quantity,
              minRequired: ruleData.minQty,
              freeQty: totalFree,
              perFreeQty: ruleData.freeQty,
              description: ruleData.description,
              product: data.product,
              promotionId: ruleData.promotionId,
              promotionName: ruleData.promotionName,
              ruleId: parseInt(ruleId)
            });
          }
        }
      }

      // Add non-qualifying items
      for (const line of order.get_orderlines()) {
        const product = line.get_product();
        // Skip already applied free items
        if (line.is_free_item) continue;
        
        if (!qualifyingItems.some((item) => item.productId === product.id)) {
          nonQualifyingItems.push({
            productId: product.id,
            productName: product.display_name,
            product
          });
        }
      }

      // Turn off loading state before showing the popup
      this.state.isLoadingFreeIssue = false;

      // Show the free issue popup
      this.dialog.add(FreeIssuePopup, {
        promotions: promotions,
        qualifyingItems,
        nonQualifyingItems,
        errorMessage: "",
        close: () => {}
      });
    } catch (err) {
      // Make sure to turn off loading state in case of error
      this.state.isLoadingFreeIssue = false;
      
      this.showPopup("ErrorPopup", {
        title: _t("Error"),
        body: _t("Error fetching free issue data: ") + err.message
      });
      console.error(err);
    }
  },

  async validateOrder(isForceValidate) {
    this.numberBuffer.capture();
    if (!this.check_cash_rounding_has_been_well_applied()) {
      return;
    }
    const linesToRemove = this.currentOrder.lines.filter((line) => {
      const rounding = line.product_id.uom_id.rounding;
      const decimals = Math.max(0, Math.ceil(-Math.log10(rounding)));
      return floatIsZero(line.qty, decimals);
    });
    for (const line of linesToRemove) {
      this.currentOrder.removeOrderline(line);
    }
    if (await this._isOrderValid(isForceValidate)) {
      // remove pending payments before finalizing the validation
      const toRemove = [];
      for (const line of this.paymentLines) {
        if (!line.is_done() || line.amount === 0) {
          toRemove.push(line);
        }
      }

      for (const line of toRemove) {
        this.currentOrder.remove_paymentline(line);
      }
      await this._finalizeValidation();
    }
  },
});