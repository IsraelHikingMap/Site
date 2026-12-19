using System;
using System.Net;
using IsraelHiking.Common.Configuration;
using IsraelHiking.DataAccessInterfaces;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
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

public class RevenueCatEntitlement
{
    [JsonPropertyName("id")]
    public string Id { get; set; }
    [JsonPropertyName("lookup_key")]
    public string LookupKey { get; set; }
}

public class RevenueCatEntitlementListResponse
{
    [JsonPropertyName("items")]
    public List<RevenueCatEntitlement> Items { get; set; }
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
    private const string MAPEAK_PROJECT_ID = "proj877f8747";
    private const string OFFLINE_MAPS_ENTITLEMENT = "offline_map";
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
            ValidateRevenueCat(userId, MAPEAK_PROJECT_ID, _options.RevenueCatApiKey)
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

    /// <summary>
    /// Grants the offline maps entitlement in the mapeak project for a month from now
    /// </summary>
    /// <remarks>The grant needs the id of the entitlement, which RevenueCat does not take its lookup key for.</remarks>
    public async Task GrantMonth(string userId)
    {
        var client = httpClientFactory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", _options.RevenueCatApiKey);
        var projectUrl = REVENUECAT_VALIDATOR_URL + MAPEAK_PROJECT_ID;
        var entitlements = await client.GetFromJsonAsync<RevenueCatEntitlementListResponse>(projectUrl + "/entitlements");
        var entitlementId = entitlements.Items.First(e => e.LookupKey == OFFLINE_MAPS_ENTITLEMENT).Id;
        var response = await client.PostAsJsonAsync(projectUrl + "/customers/" + userId + "/actions/grant_entitlement", new
        {
            entitlement_id = entitlementId,
            expires_at = DateTimeOffset.UtcNow.AddMonths(1).ToUnixTimeMilliseconds()
        });
        if (!response.IsSuccessStatusCode)
        {
            throw new HttpRequestException($"Unable to grant a month to user {userId}, code: {response.StatusCode}, {await response.Content.ReadAsStringAsync()}");
        }
        logger.LogInformation($"Granted a month of subscription to user {userId}");
    }
}
