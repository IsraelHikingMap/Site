using System.Text.Json.Serialization;

namespace IsraelHiking.Common.Api;

/// <summary>
/// The body of a call to Sherlock's webhook, sent when a submission of its form passes review or is marked as failed
/// </summary>
public class SherlockWebhookRequest
{
    [JsonPropertyName("user_id")]
    public string UserId { get; set; }
    /// <summary>
    /// "grant" for a submission that passed, "revoke" for one that was marked as failed afterwards
    /// </summary>
    [JsonPropertyName("kind")]
    public string Kind { get; set; }
}
