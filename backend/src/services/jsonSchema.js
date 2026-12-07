// Convert the Gemini schema types to JSON Schema for the other providers.
function toStrictJsonSchema(schema) {
  const result = { ...schema, type: schema.type.toLowerCase() };
  if (schema.properties) {
    result.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toStrictJsonSchema(value)])
    );
    result.required = Object.keys(result.properties);
    result.additionalProperties = false;
  }
  if (schema.items) result.items = toStrictJsonSchema(schema.items);
  return result;
}

module.exports = { toStrictJsonSchema };
