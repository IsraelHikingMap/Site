using System;
using System.Net;
using IsraelHiking.Common.Configuration;
using IsraelHiking.DataAccessInterfaces;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Threading.Tasks;
using System.Text.Json.Serialization;
using System.Collections.Generic;
using System.Text.Json;
using System.Linq;

namespace IsraelHiking.DataAccess;

public class IapticPurchaseResponse
{
    [JsonPropertyName("purchases")]
    public Dictionary<string, IapticPurchase> Purchases { get; set; }
}

public class IapticPurchase
{
    [JsonPropertyName("isExpired")]
    public bool IsExpired { get; set; }
}

public class RevenueCatEntitlementsResponse
{
    [JsonPropertyName("items")]
    public List<object> Items { get; set; }
}

public class ReceiptValidationGateway(
    IHttpClientFactory httpClientFactory,
    IOptions<NonPublicConfigurationData> options,
    IMemoryCache memoryCache,
    ILogger logger)
    : IReceiptValidationGateway
{
    private const string IAPTIC_VALIDATOR_URL = "https://validator.iaptic.com/v3/customers/";
    private const string REVENUECAT_VALIDATOR_URL = "https://api.revenuecat.com/v2/projects/";
    private static readonly TimeSpan ENTITLEMENT_CACHE_DURATION = TimeSpan.FromMinutes(10);

    private readonly NonPublicConfigurationData _options = options.Value;

    /// <summary>
    /// Tells whether a user has an active subscription
    /// </summary>
    /// <remarks>
    /// An entitled answer is reused for a while, since a tile request can not afford a round trip to the validators.
    /// Only that answer is reused, so that a user who has just subscribed is not refused by an answer from before the purchase.
    /// </remarks>
    public async Task<bool> IsEntitled(string userId)
    {
        var cacheKey = "entitlement-" + userId;
        if (memoryCache.TryGetValue(cacheKey, out _))
        {
            return true;
        }
        var results = await Task.WhenAll([
            ValidateIaptic(userId),
            ValidateRevenueCat(userId, "proj1b16c0fa", _options.RevenueCatApiKeyIHM),
            ValidateRevenueCat(userId, "proj877f8747", _options.RevenueCatApiKey)
        ]);
        var isEntitled = results.Any(r => r);
        if (isEntitled)
        {
            memoryCache.Set(cacheKey, true, ENTITLEMENT_CACHE_DURATION);
        }
        return isEntitled;
    }

    private async Task<bool> ValidateIaptic(string userId)
    {
        var client = httpClientFactory.CreateClient();
        // Docs: https://www.iaptic.com/documentation/api/v3/#api-Customers-GetCustomerPurchases
        var response = await client.GetAsync(IAPTIC_VALIDATOR_URL + userId + "/purchases?appName=il.org.osm.israelhiking&apiKey=" + _options.FoveaApiKey);
        var responseStr = await response.Content.ReadAsStringAsync();
        if (response.StatusCode != HttpStatusCode.OK)
        {
            logger.LogWarning("There was a problem communicating with the receipt validation server, code: "
                                + response.StatusCode + ", " + responseStr);
            return false;
        }
        var iapticResponse = JsonSerializer.Deserialize<IapticPurchaseResponse>(responseStr);
        var iapticEntitled = iapticResponse.Purchases.Values.Any(v => v.IsExpired == false);
        return iapticEntitled;
    }

    private async Task<bool> ValidateRevenueCat(string userId, string projectId, string privateApiKey)
    {
        var client = httpClientFactory.CreateClient();

        //https://api.revenuecat.com/v2/projects/proj1b16c0fa/customers/1257210/active_entitlements
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", privateApiKey);
        var response = await client.GetAsync(REVENUECAT_VALIDATOR_URL + projectId + "/customers/" + userId + "/active_entitlements");
        var responseStr = await response.Content.ReadAsStringAsync();
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            return false;
        }
        if (response.StatusCode != HttpStatusCode.OK)
        {
            logger.LogWarning("There was a problem communicating with the receipt validation server, code: "
                                + response.StatusCode + ", " + responseStr);
            return false;
        }
        var hasEntitlements = JsonSerializer.Deserialize<RevenueCatEntitlementsResponse>(responseStr).Items.Any();
        return hasEntitlements;
    }
}