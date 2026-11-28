/**
 * A realistic FB_PUBLIC_LOAD_DATA_ payload modelled on what docs.google.com/forms/.../viewform
 * embeds today (trimmed of irrelevant trailing metadata).
 */
export function samplePayload(emailMode: number = 0): unknown[] {
  return [
    null,
    [
      "Please fill in your details for the AI workshop.\nSeats are limited.",
      [
        [101, "Full Name", null, 0, [[1000000001, null, 1]], null, null, null, null, null, null, [null, "Full Name"]],
        [102, "Email Address", null, 0, [[1000000002, null, 1, null, [[1, 9, []]]]]],
        [103, "Mobile / WhatsApp number", "10 digits, no country code", 0, [[1000000003, null, 0]]],
        [104, "Name of your College", null, 0, [[1000000004, null, 1]]],
        [105, "Roll No.", null, 0, [[1000000005, null, 1]]],
        [
          106,
          "Year of study",
          null,
          2,
          [
            [
              1000000006,
              [
                ["First", null, null, null, 0],
                ["Second", null, null, null, 0],
                ["Third", null, null, null, 0],
                ["", null, null, null, 1],
              ],
              1,
            ],
          ],
        ],
        [
          107,
          "Topics of interest",
          "Pick all that apply",
          4,
          [
            [
              1000000007,
              [
                ["AI", null, null, null, 0],
                ["Web", null, null, null, 0],
                ["Cloud", null, null, null, 0],
                ["", null, null, null, 1],
              ],
              0,
            ],
          ],
        ],
        [108, "City", null, 3, [[1000000008, [["Mumbai"], ["Pune"], ["Delhi"]], 0]]],
        [109, "About the session", "Next page", 8, null, null, null, null, null, null, null, [null, "About the session"]],
        [110, "Rate your excitement", null, 5, [[1000000010, [["1"], ["2"], ["3"], ["4"], ["5"]], 1, ["Meh", "Very excited"]]]],
        [111, "Date of birth", null, 9, [[1000000011, null, 0, null, null, null, null, [0, 1]]]],
        [112, "Preferred slot", null, 10, [[1000000012, null, 0, null, null, null, [0]]]],
        [113, "Any comments?", null, 1, [[1000000013, null, 0]]],
        [114, "Venue map", null, 11, null, null, [["img-id", null, [740, 400, 0]]]],
        [115, "Thanks for registering!", "See you there.", 6, null],
        [116, "Upload resume", null, 13, [[1000000016, null, 1]]],
        [
          117,
          "Rate these",
          null,
          7,
          [
            [1000000171, [["Good"], ["Okay"], ["Bad"]], 1, ["Food"], null, null, null, null, null, null, null, [0]],
            [1000000172, [["Good"], ["Okay"], ["Bad"]], 0, ["Venue"], null, null, null, null, null, null, null, [0]],
          ],
        ],
      ],
      null,
      null,
      null,
      null,
      null,
      null,
      "AI Workshop Registration 2026",
      48,
      [null, null, null, 2, null, null, emailMode],
      null,
      null,
      null,
      null,
      [2],
    ],
    "/forms",
    "AI Workshop Registration (File name)",
    null,
    null,
    null,
    "",
    null,
    0,
    0,
    null,
    "",
    0,
    "e/1FAIpQLSd_TEST_FORM_ID/viewform",
    0,
    "[]",
    0,
    0,
  ];
}

export function sampleHtml(payload: unknown[] = samplePayload()): string {
  return `<!DOCTYPE html><html><head><title>AI Workshop</title></head><body>
<form action="https://docs.google.com/forms/d/e/1FAIpQLSd_TEST_FORM_ID/formResponse" method="POST">
<input type="hidden" name="fvv" value="1"><input type="hidden" name="fbzx" value="-4567891234567890123">
</form>
<script type="text/javascript" nonce="abc">var FB_PUBLIC_LOAD_DATA_ = ${JSON.stringify(payload)}
;</script>
<script nonce="abc">window.other = 1;</script>
</body></html>`;
}

export const SAMPLE_URLS = {
  viewFormUrl: "https://docs.google.com/forms/d/e/1FAIpQLSd_TEST_FORM_ID/viewform",
  formResponseUrl: "https://docs.google.com/forms/d/e/1FAIpQLSd_TEST_FORM_ID/formResponse",
};
