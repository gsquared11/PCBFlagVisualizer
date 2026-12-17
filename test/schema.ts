import { Validator } from "@cfworker/json-schema";

type Node = Record<string, any>;

// Follows OpenAPI references such as #/components/parameters/From to the object they name.
export function deref(root: Node, node: Node): Node {
  if (typeof node?.$ref !== "string") return node;
  const target = node.$ref
    .slice(2)
    .split("/")
    .reduce((parent: any, key: string) => parent?.[key.replace(/~1/g, "/").replace(/~0/g, "~")], root);
  if (!target) throw new Error(`Unresolved reference ${node.$ref}`);
  return deref(root, target);
}

// Every way a value breaks a JSON Schema 2020-12 schema from openapi.json, so a failing test names them all.
// The document's components travel with the schema so its #/components/schemas references resolve.
export function validate(root: Node, schema: Node, value: unknown): string[] {
  const validator = new Validator({ ...schema, components: root.components }, "2020-12", false);
  return validator.validate(value).errors.map((e) => `${e.instanceLocation} ${e.keyword}: ${e.error}`);
}
