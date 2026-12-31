
import { authenticate } from "../shopify.server";

// Handle CORS preflight requests.
export const loader = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin":
          "https://extensions.shopifycdn.com",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers":
          "Authorization, Content-Type",
        "Access-Control-Max-Age": "3600",
        Vary: "Origin",
      },
    });
  }

  return Response.json(
    {
      success: false,
      message: "This endpoint accepts POST requests only.",
    },
    { status: 405 }
  );
};

export const action = async ({ request }) => {
  console.log("FREE GIFT API ACTION HIT:", request.method);

  if (request.method !== "POST") {
    return Response.json(
      {
        success: false,
        error: "Method not allowed.",
      },
      { status: 405 }
    );
  }

  // Authenticate before processing the request.
  // Do not catch authentication errors here: Shopify must be
  const { admin, cors } = await authenticate.admin(request);

  console.log("SHOPIFY ADMIN AUTHENTICATION SUCCESS");

  try {
    const body = await request.json();
    const { gift } = body;

    // Validate the gift configuration.
    if (!gift || typeof gift.enabled !== "boolean") {
      return cors(
        Response.json(
          {
            success: false,
            error: "Invalid gift configuration.",
          },
          { status: 400 }
        )
      );
    }

    if (gift.enabled) {
      if (
        typeof gift.productId !== "string" ||
        !gift.productId.startsWith("gid://shopify/Product/") ||
        typeof gift.variantId !== "string" ||
        !gift.variantId.startsWith(
          "gid://shopify/ProductVariant/"
        ) ||
        !Number.isFinite(gift.minimumAmount) ||
        gift.minimumAmount <= 0
      ) {
        return cors(
          Response.json(
            {
              success: false,
              error:
                "Invalid gift product, variant, or minimum amount.",
            },
            { status: 400 }
          )
        );
      }
    }

    // Retrieve the shop ID.
    const shopResponse = await admin.graphql(`
      query GetShopId {
        shop {
          id
        }
      }
    `);

    const shopResult = await shopResponse.json();

    if (shopResult.errors?.length) {
      throw new Error(shopResult.errors[0].message);
    }

    const shopId = shopResult.data?.shop?.id;

    if (!shopId) {
      throw new Error("Unable to retrieve the shop ID.");
    }

    // Prepare storefront gift configuration.
    const storefrontGiftConfig = {
      enabled: gift.enabled,
      productId: gift.enabled ? gift.productId : "",
      variantId: gift.enabled ? gift.variantId : "",
      minimumAmount: gift.minimumAmount,
    };

    // Save the shop metafield.
    const mutationResponse = await admin.graphql(
      `#graphql
        mutation SaveFreeGiftConfig(
          $metafields: [MetafieldsSetInput!]!
        ) {
          metafieldsSet(metafields: $metafields) {
            metafields {
              id
              namespace
              key
              value
            }
            userErrors {
              field
              message
              code
            }
          }
        }
      `,
      {
        variables: {
          metafields: [
            {
              ownerId: shopId,
              namespace: "$app",
              key: "free-gift-config",
              type: "json",
              value: JSON.stringify(storefrontGiftConfig),
            },
          ],
        },
      }
    );

    const mutationResult = await mutationResponse.json();

    if (mutationResult.errors?.length) {
      throw new Error(mutationResult.errors[0].message);
    }

    const userErrors =
      mutationResult.data?.metafieldsSet?.userErrors || [];

    if (userErrors.length > 0) {
      throw new Error(
        userErrors.map((item) => item.message).join(", ")
      );
    }

    console.log("FREE GIFT CONFIGURATION SAVED SUCCESSFULLY");

    return cors(
      Response.json({
        success: true,
        message:
          "Free gift configuration synchronized successfully.",
        configuration: storefrontGiftConfig,
      })
    );
  } catch (error) {
    console.error("FREE GIFT CONFIGURATION ERROR:", error);

    return cors(
      Response.json(
        {
          success: false,
          error:
            error.message ||
            "Unable to save free gift configuration.",
        },
        { status: 500 }
      )
    );
  }
};
