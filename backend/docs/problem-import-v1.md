# Standard problem import (`shastra.problem.v1`)

The admin Problems page accepts one JSON package for every assessment type:

```json
{
  "format": "shastra.problem.v1",
  "publish": false,
  "problems": [
    {
      "title": "Hotel Booking Extractor",
      "slug": "hotel-booking-extractor",
      "type": "PROMPT_ENGINEERING",
      "difficulty": "MEDIUM",
      "tags": ["prompt_engineering"],
      "statement": "Write one prompt that extracts booking details.",
      "inputFormat": "JSON object",
      "outputFormat": "Compact JSON object",
      "constraints": "Use null for missing values.",
      "examples": [
        { "input": "...", "output": "...", "explanation": "..." }
      ],
      "testCases": [
        {
          "input": "...",
          "expectedOutput": "...",
          "isHidden": false,
          "points": 10,
          "evaluatorType": "JSON",
          "evaluatorConfig": {
            "requiredKeys": ["guest_name"],
            "allowExtraKeys": false
          }
        }
      ]
    }
  ]
}
```

`type` may be `STANDARD`, `AI_ASSISTED`, `AI_ASSISTED_CODE`, or
`PROMPT_ENGINEERING`. AI-assisted problems also provide `aiSubtype` as
`DEBUGGING` or `FEATURE_DEVELOPMENT` and may include `aiEnabled`,
`aiTokenBudget`, `aiSystemPrompt`, and `aiAllowedFullCode`.

For coding problems, `starterCode` can be one language-neutral string or a
language map. The map is not Java-specific; the currently supported Judge0
keys are `c`, `cpp`, `java`, `python`, `javascript`, `typescript`, `go`,
`rust`, `csharp`, `kotlin`, `swift`, `ruby`, and `php`.

The UI has `Download template` and `Choose JSON & import`. Selecting a valid
JSON file imports it immediately as drafts unless `Publish immediately` is
enabled. A single problem object or an array is also accepted for convenience.
