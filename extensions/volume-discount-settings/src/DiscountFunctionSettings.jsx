
import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useState, useMemo } from "preact/hooks";

const DEFAULT_TIERS = [
  { minimumAmount: 2000, percentage: 5 },
  { minimumAmount: 4000, percentage: 10 },
  { minimumAmount: 6000, percentage: 15 },
];

const DEFAULT_GIFT = {
  enabled: false,
  productId: "",
  variantId: "",
  minimumAmount: 5000,
};

export default async () => {
  render(<App />, document.body);
};

function parseMetafield(value) {
  try {
    const parsed = JSON.parse(value || "{}");

    return {
      tiers:
        Array.isArray(parsed.tiers) && parsed.tiers.length
          ? parsed.tiers
          : DEFAULT_TIERS,
      gift: {
        ...DEFAULT_GIFT,
        ...(parsed.gift || {}),
      },
    };
  } catch {
    return {
      tiers: DEFAULT_TIERS,
      gift: DEFAULT_GIFT,
    };
  }
}

function App() {
  const { applyMetafieldChange, data } = shopify;

  const metafieldConfig = useMemo(() => {
    const metafield = data?.metafields?.find(
      (item) => item.key === "function-configuration"
    );

    return parseMetafield(metafield?.value);
  }, [data?.metafields]);

  const [tiers, setTiers] = useState(() =>
    metafieldConfig.tiers.map((tier) => ({ ...tier }))
  );

  const [gift, setGift] = useState(() => ({
    ...metafieldConfig.gift,
  }));

  const [initialTiers] = useState(() =>
    metafieldConfig.tiers.map((tier) => ({ ...tier }))
  );

  const [initialGift] = useState(() => ({
    ...metafieldConfig.gift,
  }));

  const [giftProductTitle, setGiftProductTitle] = useState("");

  const [error, setError] = useState("");

  function updateTier(index, field, value) {
    setTiers((previous) =>
      previous.map((tier, i) =>
        i === index
          ? { ...tier, [field]: value === "" ? "" : Number(value) }
          : tier
      )
    );

    setError("");
  }

  function updateGift(field, value) {
    setGift((previous) => ({
      ...previous,
      [field]: value,
    }));

    setError("");
  }

  async function selectGiftProduct() {
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
        selectionIds: gift.productId
          ? [{ id: gift.productId }]
          : undefined,
        filter: {
          variants: true,
        },
      });

      if (!selected || selected.length === 0) {
        return;
      }

      const product = selected[0];
      const variant = product.variants?.[0];

      if (!variant) {
        setError("The selected product has no available variant.");
        return;
      }

      updateGift("productId", product.id);
      updateGift("variantId", variant.id);
      setGiftProductTitle(product.title || "");
    } catch (err) {
      console.error(err);
      setError("Unable to select the gift product.");
    }
  }

  function validateConfiguration() {
    for (let i = 0; i < tiers.length; i++) {
      const tier = tiers[i];

      if (
        !Number.isFinite(tier.minimumAmount) ||
        tier.minimumAmount <= 0
      ) {
        return `Tier ${i + 1}: Enter a valid minimum cart amount.`;
      }

      if (
        !Number.isFinite(tier.percentage) ||
        tier.percentage <= 0 ||
        tier.percentage > 100
      ) {
        return `Tier ${i + 1}: Discount must be between 1 and 100.`;
      }

      if (
        i > 0 &&
        tier.minimumAmount <= tiers[i - 1].minimumAmount
      ) {
        return "Minimum cart amounts must increase with each tier.";
      }
    }

    if (gift.enabled) {
      if (!gift.productId || !gift.variantId) {
        return "Please select a gift product with an available variant.";
      }

      if (
        !Number.isFinite(gift.minimumAmount) ||
        gift.minimumAmount <= 0
      ) {
        return "Enter a valid minimum cart amount for the free gift.";
      }
    }

    return "";
  }


async function saveConfiguration() {
  const validationError = validateConfiguration();

  if (validationError) {
    setError(validationError);
    return;
  }

  try {
    // 1. Save the existing Shopify Function configuration.
    const result = await applyMetafieldChange({
      type: "updateMetafield",
      namespace: "$app",
      key: "function-configuration",
      value: JSON.stringify({
        tiers,
        gift,
      }),
      valueType: "json",
    });

    if (result?.type === "error" || result?.success === false) {
      throw new Error(
        result.message || "Unable to save discount configuration."
      );
    }
console.log("SENDING FREE GIFT CONFIGURATION:", gift);
    // 2. Synchronize the gift configuration with the shop metafield.

const response = await fetch("/api/gift-config", {

  method: "POST",
  headers: {
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    gift: {
      enabled: gift.enabled,
      productId: gift.productId,
      variantId: gift.variantId,
      minimumAmount: gift.minimumAmount,
    },
  }),
});
console.log("GIFT CONFIG RESPONSE CHECK:", {
  status: response.status,
  redirected: response.redirected,
  responseUrl: response.url,
  retryHeader: response.headers.get(
    "X-Shopify-Retry-Invalid-Session-Request"
  ),
});
const responseText = await response.text();

let responseData;

try {
  responseData = JSON.parse(responseText);
} catch {
  throw new Error(
    `Backend returned an invalid response. HTTP ${response.status}`
  );
}

if (!response.ok || !responseData.success) {
  throw new Error(
    responseData.error || `Request failed: ${response.status}`
  );
}


    setError("");
  } catch (err) {
    console.error("Configuration save error:", err);
    setError(
      err.message || "Unable to save discount configuration."
    );
  }
}


  function resetConfiguration() {
    setTiers(initialTiers.map((tier) => ({ ...tier })));
    setGift({ ...initialGift });
    setGiftProductTitle("");
    setError("");
  }

  return (
    <s-function-settings
      onSubmit={(event) => {
        event.waitUntil?.(saveConfiguration());
      }}
      onReset={resetConfiguration}
    >
      <s-heading>
        App-Killer Volume Discount
      </s-heading>

      <s-section>
        <s-stack gap="base">

          <s-text>
            Configure automatic discounts based on the customer's cart subtotal.
          </s-text>

          {error ? (
            <s-banner tone="critical">
              {error}
            </s-banner>
          ) : null}

          {tiers.map((tier, index) => (
            <s-section key={index}>
              <s-stack gap="base">

                <s-heading>
                  Discount Tier {index + 1}
                </s-heading>

                <s-number-field
                  label="Minimum cart amount (INR)"
                  name={`minimumAmount-${index}`}
                  value={String(tier.minimumAmount)}
                  min={1}
                  onChange={(event) =>
                    updateTier(
                      index,
                      "minimumAmount",
                      event.currentTarget.value
                    )
                  }
                />

                <s-number-field
                  label="Discount percentage"
                  name={`percentage-${index}`}
                  value={String(tier.percentage)}
                  min={1}
                  max={100}
                  suffix="%"
                  onChange={(event) =>
                    updateTier(
                      index,
                      "percentage",
                      event.currentTarget.value
                    )
                  }
                />

              </s-stack>
            </s-section>
          ))}

          <s-divider />

          <s-heading>
            Free Gift with Purchase
          </s-heading>

          <s-checkbox
            label="Enable Free Gift"
            checked={gift.enabled}
            onChange={(event) =>
              updateGift("enabled", event.currentTarget.checked)
            }
          />

          {gift.enabled ? (
            <s-stack gap="base">

              <s-text>
                Select the product customers must add to their cart
                to receive a 100% discount.
              </s-text>

              <s-button onClick={selectGiftProduct}>
                Select Gift Product
              </s-button>

              {gift.productId ? (
                <s-text>
                  Selected Product ID: {gift.productId}
                </s-text>
              ) : (
                <s-text>
                  No gift product selected.
                </s-text>
              )}

              <s-text>
                Variant ID: {gift.variantId || "NOT SAVED"}
              </s-text>

              <s-number-field
                label="Minimum cart subtotal for free gift (INR)"
                name="giftMinimumAmount"
                value={String(gift.minimumAmount)}
                min={1}
                onChange={(event) =>
                  updateGift(
                    "minimumAmount",
                    event.currentTarget.value === ""
                      ? ""
                      : Number(event.currentTarget.value)
                  )
                }
              />

              <s-text>
                Customers must manually add the selected gift product
                to their cart. The discount function will apply
                a 100% discount when the cart qualifies.
              </s-text>

            </s-stack>
          ) : null}

          <s-divider />

          <s-text>
            The highest eligible volume discount tier will be applied
            automatically. Free Gift eligibility is evaluated separately.
          </s-text>

        </s-stack>
      </s-section>
    </s-function-settings>
  );
}
