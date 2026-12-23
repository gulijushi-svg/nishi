# NishiLang 1

A module describes values, pure decisions over a decoded response, a boundary to native
services and synthetic examples. `nishi-spec/electricity.nishi` and
`nishi-spec/classroom.nishi` are the complete examples. The specification uses the Android
parsers as the reference when existing ports differ. In particular, JSON `true` is never
a number, room errors can span a newline and a bad member invalidates an entire room list.
The classroom parser skips malformed rows individually.

One UTF-8 file `name.nishi` defines one independent namespace. An optional
`name.nishi.test` adds fixtures and tests. No imports, loops, dynamic evaluation, target
fragments, UI, transports or built-in cryptography. Host code supplies timestamps,
session state and signing. Nothing changes the shipping call sites.

## Grammar

The 15 declaration and control words are `model union enum const table fn extern service
endpoint fixture test let if return match`. Endpoint keys, type names, booleans and `null`
are contextual. Whitespace and `//` line or non-nested `/* … */` comments separate tokens.
Whitespace is the C set: space, tab, LF, VT (U+000B), FF (U+000C) and CR. Other Unicode
spaces, including NBSP and U+2028, are ordinary characters and are rejected outside
strings and comments. Identifiers use ASCII letters, digits and underscore with a
non-digit first character. Module stems follow `[a-z][a-z0-9_]*` and must be valid Kotlin
package names. Native keywords and the `_ns` prefix are reserved. Numbers use decimal
syntax, with optional fraction and exponent. Strings use JSON escapes in double quotes
or literal multiline text between backticks. A UTF-8 BOM is allowed only at the start of
a file; a later U+FEFF is an unexpected character. Locations are one-based UTF-16 line
and column positions. Every compiler diagnostic, including an invalid module stem, names
that file, line and column. Expressions, types and other nested constructs may nest at
most 256 levels; deeper input is a diagnostic rather than a crash.

```ebnf
module    = { model | union | enum | binding | function | external | service | fixture | test } ;
model     = "model" id "{" field { "," field } [ "," ] "}" ;
field     = id ":" type [ ( "=" | "=>" ) expr ] ;
union     = "union" id "{" variant { "," variant } [ "," ] "}" ;
variant   = id [ "(" [ params ] ")" ] ;
enum      = "enum" id "{" id { "," id } [ "," ] "}" ;
binding   = ( "const" | "table" ) id ":" type "=" expr ";" ;
function  = "fn" signature ( "=" expr ";" | block ) ;
external  = "extern" "fn" signature ";" ;
signature = id "(" [ params ] ")" ":" type ;
params    = param { "," param } [ "," ] ;
param     = id ":" type [ "=" expr ] ;
type      = ( id | ("List" | "Set") "<" type ">" | "Map" "<" type "," type ">" ) [ "?" ] ;
block     = "{" { local | "if" expr "return" expr ";" } "return" expr ";" "}" ;
local     = "let" id [ ":" type ] "=" expr ";" ;
service   = "service" id "{" endpoint { endpoint } "}" ;
endpoint  = "endpoint" signature "{" { id ":" expr ";" } "}" ;
fixture   = "fixture" id "=" string ";" ;
test      = "test" string "{" { local | expr "=>" expr ";" } "}" ;
expr      = binary [ "?" expr ":" expr ] ;
binary    = unary { op unary } ;
op        = "??" | "||" | "&&" | "==" | "!=" | "<" | ">" | "<=" | ">=" | "+" | "-" | "*" | "/" | "%" ;
unary     = ( "!" | "-" ) unary | primary { "." id | "(" [ args ] ")" } ;
primary   = id | string | number | "true" | "false" | "null" | "(" expr ")"
          | "[" [ expr { "," expr } [ "," ] ] "]"
          | "{" [ pair { "," pair } [ "," ] ] "}" | match ;
pair      = expr ":" expr ;
args      = arg { "," arg } [ "," ] ;
arg       = expr | ( id | "(" id { "," id } [ "," ] ")" ) "=>" expr ;
match     = "match" expr "{" arm { "," arm } [ "," ] "}" ;
arm       = id [ "(" id { "," id } [ "," ] ")" ] "=>" expr ;
id        = ( letter | "_" ) { letter | digit | "_" } ;
letter    = "A" … "Z" | "a" … "z" ;
digit     = "0" … "9" ;
number    = ( "0" | ( "1" … "9" ) { digit } ) [ "." digit { digit } ]
            [ ( "e" | "E" ) [ "+" | "-" ] digit { digit } ] ;
string    = jsonQuotedString | "`" { nonBacktick } "`" ;
```

Binary precedences from loose to tight are `??` (right associative), `||`, `&&`,
equality, comparison, `+ -`, then `* / %`. The other binary operators associate left.
Use parentheses to disambiguate. A match is allowed only as the final return expression.
Bind each payload in declaration order. No catch-all arm. Guards exit early. After
`if x == null return …;` the local `x` is non-optional.

```nishi
model Reading { room: String, kwh: Double = 0.0, low: Bool => kwh < 5.0 }
union Reply { Ok(value: Reading), Absent }
fn needsAlert(result: Reply): Bool = match result {
  Ok(r) => r.low, Absent => false
};
fn parseReply(raw: String): Reply {
  let doc = unwrapJson(raw, 4);
  let name = firstText(doc, ["roomfullname", "roomnum"]);
  if blank(name) return Reply.Absent;
  return Reply.Ok(Reading(name, number(doc, "odd") ?? 0.0));
}
fixture vacant = "{\"roomlist\":[]}";
test "no alert for an absent room" {
  needsAlert(parseReply(vacant)) => false;
  needsAlert(parseReply(`{"roomnum":"B2","odd":"3"}`)) => true;
}
```

## Values and native types

Types are nominal. Fields, parameters and locals are immutable. Stored fields use `=`
for a default, getters use `=>` and refer to stored fields by name. Calls and construction are
positional with trailing defaults. Use `Type.Case` for empty variants and enums and
`Type.Case(values)` for payloads. No implicit conversions of variables. Context types
integer literals as `Int`, `Long` or `Double`. Use explicit types for empty collections
and bare null. Lists and sets use `[a, b]` with contextual typing. Maps use `{k: v}`.
Tables are constant maps with unique literal keys. Constants contain literal values,
constructors, enum cases, collections or earlier constants. Sets and map keys use scalar types
with portable equality. Only optional types accept null. Coalescing is lazy. Scalar
comparison uses value equality. Test assertions compare full values natively.

| Source | Kotlin / JVM | Swift 5.9 | ArkTS API 12 |
| --- | --- | --- | --- |
| String, Bool | String, Boolean | String, Bool | string, boolean |
| Int, Long, Double | Int, Long, Double | Int, Int64, Double | number |
| T? | T? | T? | T or undefined |
| List<T>, Set<T> | List<T>, Set<T> | [T], Set<T> | ReadonlyArray<T>, ReadonlySet<T> |
| Map<K,V> | Map<K,V> | [K: V] | ReadonlyMap<K,V> |
| model | @Serializable data class | public struct | exported class with readonly fields |
| enum | @Serializable enum class | public raw string enum | typed string cases |
| union | @Serializable sealed interface | public associated-value enum | union of tagged classes |
| Json | Any with JSONObject.NULL | Any with NSNull | Object or null |
| Envelope | native helper | native helper | native helper |
| Url | native helper | native helper | native helper |
| Host | interface | Sendable protocol | interface |

Use signed 32-bit Ints, finite Doubles and exact integer Longs within ±(2^53−1) for
millisecond timestamps and masks. Int arithmetic is two's-complement: `+`, `-`, `*` and
unary `-` wrap modulo 2^32, the same result on Kotlin, Swift and ArkTS. Int and Long
division truncates toward zero. Int `MIN / -1` wraps to `MIN`, and `MIN % -1` is 0.
Int or Long division or remainder by zero yields 0. Double arithmetic follows IEEE 754,
including infinities from division by zero. Long values outside ±(2^53−1) are not
portable. An optional type accepts the corresponding non-optional value, so `Int? == Int`
is well-typed and compares by value when the left side is present.
Swift stored values conform to Codable, Equatable and Sendable. Transient Json,
Envelope, injected Host and request objects are excluded from stored models. The
generated APIs use native read-only collection views. A host must relinquish mutation of
collections supplied to a constructor. The wire contract covers parsing and
business results. Object serialization follows the conventions of each language.
A source `null` denotes absence. A decoded JSON null is a present `Json` value, even
in `value ?? fallback`. Nested optionals flatten to one layer on lookup or selection.
An invalid case, duplicate tag, unresolved symbol or non-exhaustive match fails before
the compiler writes files.

## Primitive reference

| Operations | Contract |
| --- | --- |
| `unwrapJson(raw, maxDepth)` | Decode a JSON document per step until the result is not a string. Return absent on malformed input, trailing garbage or exhaustion. JSON null remains a decoded value. |
| `objectJson(raw?)` | Forgiving single-object parse for classroom endpoints. Missing, invalid or non-object input yields absence. |
| `peelBody(root, levels, stringDepth, messageKeys)` | Visit at most `levels` objects including the payload. Track the last nonblank aliased message. Decode each string body with its own budget. Return an Envelope with `payload: Json?`, `message: String`, `malformed: Bool` and `blank: Bool`. A blank body sets both flags. A non-object document or exhausted object budget discards the message. A non-string, non-object body retains it. |
| `has(obj,key)`, `isObject(value)`, `jsonField(obj,key)` | Distinguish missing fields, explicit null, non-objects and empty arrays, or traverse nested JSON values. |
| `text(obj,key)`, `firstText(obj,keys)`, `jsonText(value)`, `stringField(obj,key)` | Trim, discard missing, JSON null, blank and the exact literal `"null"`. `stringField` requires a strict JSON string. |
| `firstArray(obj,keys)`, `jsonArray(raw)`, `objectValuesByIntKey(obj)` | First actual array, root JSON array, or object values ordered by integer key. |
| `number(obj,key)`, `intField(obj,key)`, `longField(obj,key)`, `flagField(obj,key)` | Numeric value or trimmed numeric string. A JSON number for `intField` truncates toward zero and wraps to signed 32-bit; a non-finite JSON number yields 0. A numeric string that `strictInt` rejects is parsed as a decimal, maps NaN to 0, then truncates toward zero and clamps to `Int`. `longField` reads exact safe integers (`±(2^53−1)`). `flagField` reads `true`, `1`, `"1"`, `"true"`. |
| `numericEquals(obj,key,n)`, `stringEquals(obj,key,s)` | Check the original type before comparing. Trim only strings. |
| `trim`, `blank`, `lower`, `upper`, `str`, `startsWith`, `endsWith`, `contains`, `containsCI`, `strLen`, `takeStr`, `sliceStr`, `indexOf`, `split`, `join`, `replace`, `stripHtml` | String cleanup, UTF-16 indexing/slicing, splitting/joining, HTML entity/tag stripping, scalar formatting and substring tests. `contains` also takes a list or set. |
| `matches`, `matchesCI`, `extract`, `extractGroup`, `extractGroupCI`, `extractAll`, `extractAllCI`, `replaceRegex`, `replaceFirstRegex` | Portable regex matching (`matches`/`extract` span newlines; multiline capture/replace helpers use literal replacements, including every `$` in the replacement text). |
| `strictInt(s)`, `strictLong(s)`, `toLong(n)`, `toInt(n)`, `absLong(n)` | Strict decimal integer parsing (32-bit `Int` or safe 64-bit `Long`) and explicit numeric conversions. |
| `parseUrl(raw)`, `urlDecode(s)`, `urlEncode(s)`, `base64UrlDecode(s)` | Portable RFC-3986 URL parser (`Url` helper), percent-encoding/decoding and Base64/Base64URL UTF-8 decoding. |
| `shanghaiMillis`, `shanghaiYear`, `shanghaiMonth`, `shanghaiDay`, `shanghaiHour`, `shanghaiMinute`, `shanghaiIsoWeekday`, `shanghaiAddDays`, `shanghaiDateMillis` | Pure Gregorian UTC+8 (`Asia/Shanghai`) campus calendar arithmetic independent of host timezone. |
| `compare(a,b)`, `naturalCompare(a,b)` | Signed order. String order compares UTF-16 units. Natural order compares digit runs by significant length and lexically after removing leading zeros, then case-insensitive characters. |
| `mask(positions,limit)` | One-based bits of an Int list or set, ignoring positions outside 1…limit. Empty result becomes 1. Limit 1…30. |
| `size(xs)`, `lookup(map,key)`, `first(xs)`, `last(xs)`, `concat(a,b)`, `take(xs,n)` | Collection count, optional lookup, ends, concatenation and prefix slicing. |
| `map(xs,x => value)`, `mapIndexed(xs,(i,x) => value)`, `compactMap(xs,x => value?)`, `filter(xs,x => keep)` | Ordered list transforms. Compact mapping discards absent results. |
| `priority(xs,x => rank)`, `distinctBy(xs,x => key)` | First lowest Int rank or absence, and stable first-per-key deduplication. |
| `groupBy(xs,x => key,(first,rows) => value)`, `pairKey(a,b)` | Project nonempty groups in encounter order. Length-prefixed string pairs avoid delimiter collisions. |
| `sort(xs,(a,b) => order)`, `sumBy(xs,x => n)` | Stable ascending comparator sort of a copy and Int sum. |
| `nowMillis()` | Native wall clock. Supply an explicit timestamp in fixtures. |

Whitespace follows Kotlin `Char.isWhitespace`, including U+001C through U+001F and
excluding U+FEFF. Share well-formed JSON and represent identifiers as strings. Platform
decoders differ on extensions such as unquoted keys and trailing commas, on duplicate
keys, and on how they print numbers or nested objects coerced to text. Keep numbers
within the portable range above and use explicit numeric operations for readings.

## Services and tests

This builder continues the `Reply` example above.

```nishi
extern fn signedEnvelope(account: String): String;
service Dorm {
  endpoint read(host: Host, base: String, account: String): Reply {
    method: POST;
    url: "{base}/rooms";
    query: {"method": "read"};
    form: {"encryptData": host.signedEnvelope(account)};
    headers: {"Accept": "application/json"};
    expires: status == 302 || contains(body, "login_slogin");
    parse: parseReply(body);
  }
}
```

Every endpoint supplies `method`, `url`, `expires` and `parse`. Methods are GET, POST, PUT,
PATCH and DELETE. GET disallows a form. The expiry expression has `status: Int` and
`body: String` in scope and returns Bool. The parser receives only `body` plus the
endpoint parameters. URL placeholders are String parameters.
They interpolate verbatim, so pass a trusted base and already-encoded path segments.
Query, form and header maps are optional and contain raw strings. The native transport
encodes them once, supplies cookies, handles redirects and calls `request.expired(status,
body)` before `request.parse(body)`. The response expression must have the endpoint's
declared result type. No ambient executor or global host. Declare native operations via
`extern fn` and call them on a typed `Host` parameter. The host owns all platform IO,
envelope crypto and session recovery. Tests use synthetic values only.

A test contains one or more `actual => expected;` assertions and optional immutable
locals. They lower to JUnit 4, XCTest and node:test. Fixtures are private test strings.
No DSL or fixtures are evaluated inside the app.

## ArkTS constraints

Native output uses the erasable TypeScript subset so Node 22.18 can import `.ts` directly.
Use explicit types on parameters, returns, locals and fields, named classes, typed
constructors, fixed discriminants and typed Map/Set operations. No `any`, `unknown`,
anonymous object shapes, untyped object literals, parameter properties, dynamic field
creation or TypeScript runtime enums. JSON access goes through a checked object test
and a typed Record. Host test modules are plain ESM. See [the verification guide](README.md) for
the dependency-free guard and the optional DevEco linter check.
