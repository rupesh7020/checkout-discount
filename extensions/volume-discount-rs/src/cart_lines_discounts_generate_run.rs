
use super::schema;
use shopify_function::prelude::*;
use shopify_function::Result;

#[derive(Deserialize)]
#[shopify_function(rename_all = "camelCase")]
pub struct Configuration {
    pub tiers: Vec<DiscountTier>,
    pub gift: Option<GiftConfiguration>,
}

#[derive(Deserialize)]
#[shopify_function(rename_all = "camelCase")]
pub struct GiftConfiguration {
    pub enabled: bool,
    pub product_id: String,
    pub minimum_amount: f64,
}

#[derive(Deserialize)]
#[shopify_function(rename_all = "camelCase")]
pub struct DiscountTier {
    pub minimum_amount: f64,
    pub percentage: f64,
}

#[shopify_function]
fn cart_lines_discounts_generate_run(
    input: schema::cart_lines_discounts_generate_run::Input,
) -> Result<schema::CartLinesDiscountsGenerateRunResult> {

    // 1. Exclude B2B and VIP customers from all discounts.
    let is_excluded_customer = input
        .cart()
        .buyer_identity()
        .and_then(|buyer| buyer.customer())
        .map(|customer| *customer.has_any_tag())
        .unwrap_or(false);

    if is_excluded_customer {
        return Ok(schema::CartLinesDiscountsGenerateRunResult {
            operations: vec![],
        });
    }

    // 2. Get cart subtotal.
    let cart_subtotal = input
        .cart()
        .cost()
        .subtotal_amount()
        .amount();

    // 3. Check supported discount classes.
    let discount_classes = input.discount().discount_classes();

    let has_order_discount = discount_classes
        .contains(&schema::DiscountClass::Order);

    let has_product_discount = discount_classes
        .contains(&schema::DiscountClass::Product);

    // 4. Read merchant configuration.
    let configuration = input
        .discount()
        .metafield()
        .map(|metafield| metafield.json_value());

    let mut operations = vec![];

    if let Some(configuration) = configuration {

        // 5. Apply the highest eligible tiered ORDER discount.
        if has_order_discount {
            let discount_percentage = configuration
                .tiers
                .iter()
                .filter(|tier| {
                    cart_subtotal.0 >= tier.minimum_amount
                        && tier.percentage > 0.0
                })
                .max_by(|a, b| {
                    a.minimum_amount.total_cmp(&b.minimum_amount)
                })
                .map(|tier| tier.percentage);

            if let Some(discount_percentage) = discount_percentage {
                operations.push(
                    schema::CartOperation::OrderDiscountsAdd(
                        schema::OrderDiscountsAddOperation {
                            selection_strategy:
                                schema::OrderDiscountSelectionStrategy::First,

                            candidates: vec![
                                schema::OrderDiscountCandidate {
                                    targets: vec![
                                        schema::OrderDiscountCandidateTarget::OrderSubtotal(
                                            schema::OrderSubtotalTarget {
                                                excluded_cart_line_ids: vec![],
                                            },
                                        ),
                                    ],

                                    message: Some(format!(
                                        "{}% OFF - Volume Discount",
                                        discount_percentage
                                    )),

                                    value:
                                        schema::OrderDiscountCandidateValue::Percentage(
                                            schema::Percentage {
                                                value: Decimal(discount_percentage),
                                            },
                                        ),

                                    conditions: None,
                                    associated_discount_code: None,
                                },
                            ],
                        },
                    ),
                );
            }
        }

        // 6. Apply FREE GIFT product discount independently.
        if has_product_discount {
            if let Some(gift) = &configuration.gift {

                if gift.enabled
                    && cart_subtotal.0 >= gift.minimum_amount
                {
                    let gift_targets: Vec<
                        schema::ProductDiscountCandidateTarget
                    > = input
                        .cart()
                        .lines()
                        .iter()
                        .filter_map(|line| {
                            let variant = match line.merchandise() {
                                schema::cart_lines_discounts_generate_run::input::cart::lines::Merchandise::ProductVariant(variant) => variant,
                                schema::cart_lines_discounts_generate_run::input::cart::lines::Merchandise::Other => return None,
                            };

                            let product_id = variant.product().id().to_string();

                            if product_id == gift.product_id {
                                Some(
                                    schema::ProductDiscountCandidateTarget::CartLine(
                                        schema::CartLineTarget {
                                            id: line.id().clone(),
                                            quantity: None,
                                        },
                                    ),
                                )
                            } else {
                                None
                            }
                        })
                        .collect();

                    if !gift_targets.is_empty() {
                        operations.push(
                            schema::CartOperation::ProductDiscountsAdd(
                                schema::ProductDiscountsAddOperation {
                                    selection_strategy:
                                        schema::ProductDiscountSelectionStrategy::First,

                                    candidates: vec![
                                        schema::ProductDiscountCandidate {
                                            targets: gift_targets,

                                            message: Some(
                                                "Free Gift".to_string()
                                            ),

                                            value:
                                                schema::ProductDiscountCandidateValue::Percentage(
                                                    schema::Percentage {
                                                        value: Decimal(100.0),
                                                    },
                                                ),

                                            associated_discount_code: None,
                                            prerequisites: None,
                                        },
                                    ],
                                },
                            ),
                        );
                    }
                }
            }
        }
    }

    // 7. Return all eligible discount operations.
    Ok(schema::CartLinesDiscountsGenerateRunResult {
        operations,
    })
}
