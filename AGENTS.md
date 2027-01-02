# Agent instructions

## Product

mapeak is a global app. Many of its users are in Israel because it started as Israel Hiking Map, but a
feature is designed for the whole world first. A data source, a service or a layout that only works for
Israel can improve what Israel gets, never be the base of it - an answer that leaves the rest of the
world with nothing is not an answer.

## Code style

### Comments

Do not write comments inside a method body. Anything worth explaining belongs in the TSDoc of the
method, the type or the field it is about - in the C# code, in the XML documentation of the member,
using `<remarks>` for what does not fit the summary.

A comment inside a method is invisible to whoever reads the method from the outside, is not carried
over when the method is called from somewhere else, and drifts out of place as the body is edited.
The documentation of the member it belongs to is read by anyone who uses it, shows up on hover and
stays attached to what it describes.

When the explanation is about one specific line rather than the method as a whole, that is usually a
sign that the line should be its own well named method, documented as such.

Keep that documentation short - a couple of sentences, and rarely more than three. It is there to say
what a reader can not get from the name and the signature: why the member exists, or what would go
wrong without it. Recounting what the body does, restating the parameters, or writing down the reasoning
that led to the code is noise that pushes the code off the screen and goes stale the moment the body
changes. If the explanation does not fit in a few sentences, the member is usually doing too much.

This does not apply to test files, where the `describe`/`it` description is what documents the test
and a comment is the only place left to say why an expectation is what it is.

### Naming

Name a type, a method or a variable the way the code next to it already names the same kind of thing,
and look for that before inventing a name: the details a component lays out are a `...Details` built by
a `get...` method, as in `OfflineManagementComponent` and `RouteStatisticsComponent`. A name the reader
already knows tells them what the thing is before they read it, while a new word has to be learned, and
two words for one thing leave them wondering how the two differ.

Do not add private `To<Type>` helpers, even where the code next to it has them. Such a name only repeats
the return type and hides what the method does: name it after the work, such as `MeasureInstructions` and not
`ToMeasuredInstructions`, and when all it does is copy fields, write the mapping where it is used.

Prefer the plain word for what a thing is over a clever one - a `TimelineSegment` rather than a stretch,
a `forecast` rather than something located. For what comes from an outside API, use the API's own names,
such as MET Norway's `ForecastTimeStep` and `next_1_hours`, so it can be looked up in the API's
documentation.

### Methods

Do not make a method `static` when it is only called from inside its own class - make it a private
method of the instance. A `static` method on a service reads as part of its public API and invites
callers to reach for it without the service, and a test that calls it directly pins the helper instead
of testing the behaviour of the public method it serves.

### State

Keep state that the app reads in the store - `inMemoryState` for what lives only until the app closes -
and not in the fields of a service. A field of a service is invisible to anything that does not hold the
service, can not be selected or reacted to, and has to be reset by hand, while the store already has one
place for each value, an action for each change, and can be set up directly in a test with `store.reset`.

### Signals

Do not use `effect`. A value that follows other signals is a `computed`, a component that has to react
to one of its inputs - load something for it, reset its state - does that in `ngOnChanges` for that
input, and code that reacts to the state does it in a subscription to `store.select`. An `effect` runs
again whenever any signal it happens to read changes, so what triggers it is not written anywhere and
can only be found by reading every call it makes, and it changes the moment one of those calls starts
reading another signal.

### State

State that more than one component reads belongs in the store, not in a new service that holds a signal
or a field for it. What should be gone when the app starts again goes into `InMemoryState`, with its
action in `in-memory.reducer.ts`, and the rest into the state it belongs to. The store is where the
reader of the code looks for the app's state and where every change to it is an action with a name,
while a service with a field is one more place to find and can be written from anywhere that injects it.

### Tests

Do not replace a module with `vi.mock("some-package", ...)`, and do not build a stand-in for a third
party plugin with `vi.hoisted`. A module mock swaps the real thing out for the whole file, so the test
stops exercising the code that talks to that dependency and starts exercising a hand written imitation
of it. It keeps passing when the real plugin changes its behaviour, its event names or its arguments,
which is exactly when a test is supposed to fail.

Test through the seams the app already has instead: a service that is injected can be given a stand-in
through the test bed, an object the app owns can be spied on, and the part of the method that does not
need the plugin can be tested on its own. Whatever is left - the code that only runs against the real
native plugin - is covered by running the app on a device, not by asserting against an imitation.

Declare a helper shared by several tests as a function and not as a lambda assigned to a `const`. A
function declaration is hoisted, so the helpers can sit below the tests that read them instead of
pushing the first `it` down the file, and it carries its own name into a stack trace. This is about
the helpers of the test file - the callbacks handed to `describe` and `it` stay arrow functions.

Do not add a spec for a component. The unit tests cover services and the logic they hold, while a component
is checked by running the app, where its template, its map and its layout are the real ones.

## UI

Build the UI with the tailwind utility classes that are already set up in `src/scss/import-tailwind.css`,
and reach for a component `.scss` file only for what they cannot express - a keyframe animation, a
value that has to be computed. A utility class in the template is visible next to the markup it styles
and disappears with it, while a rule in a stylesheet outlives the element it was written for and no one
dares delete it.

### Angular Material

Change how a Material component looks through its public API only: its inputs, the config it is opened
with such as a dialog's `width`, `maxHeight` and `panelClass`, the `mat.<component>-overrides` mixins
(scoped to a class in `src/scss/common.scss` when only some instances need it, like `.error-button`),
and the `--mat-sys-*` system variables. Do not select Material's own elements by their class names -
`.mat-mdc-*`, `.mdc-*`, `.mat-expansion-panel-body` - in a stylesheet or in a tailwind variant such as
`[&_.mat-mdc-dialog-container]:max-h-none`. Those classes are the component's internals: a Material
release can rename or restructure them without a breaking change note, and the rule then silently stops
matching, while the public API is kept or migrated by `ng update`.

## Generated files

Some files under `IsraelHiking.Web/src` are the output of a script and are committed alongside their
input. Editing the output by hand works until the next time the script runs, at which point the edit
is silently overwritten - change the input and run the script instead.

### Translations

`src/translations/*.json` are generated by `npm run extract` from the `gettextCatalog.getString("...")`
calls in `src/application/services/resources.service.ts`, which is the only place a user facing string
is declared. The script collects the strings, sorts them, keeps the translation already on file for
each one, writes `__MISSING__` into every language but `en-US` for a string it has not seen before,
and bumps the `?sign=` timestamp in `resources.service.ts` so clients reload the new files.

To add or change a string, edit `resources.service.ts`, run `npm run extract` and then fill in the
`__MISSING__` values in every other language file in `src/translations`. Never add a key straight to a
json file - a key with no `getString` behind it is dropped on the next run.

The English string is also the lookup key, so rewording one is a rename: the old key disappears from
every language and the new key comes back as `__MISSING__`, and the translations of the old wording
have to be carried over by hand. Rename the `ResourcesService` member in the same commit when the new
wording no longer matches its name - the member name is what the templates read, and a name that
describes the previous wording is the reason stale terminology survives a rename.

### Icons

The ui icon font, `src/fonts/mapeak.woff2` and `src/fonts/icons.css`, is generated by
`npm run generate-icon-font` from the svgs in `scripts/font-SVGs` and `scripts/SVGs`, where every svg
becomes an `icon-<file name>` class. To add or replace an icon, add or replace the svg and run the
script. The map sprite in `src/content/sprite` is generated by `npm run generate-sprite` from the same
`scripts/SVGs` folder, so an svg that both the ui and the map draw is edited once and both scripts run.

An icon is more than its svg. Which `icon-` name a feature gets is decided in two places that have to
be changed together - `TagsHelper.GetIconColorCategoryForTags` on the server, for a feature read back
from OSM, and `osm-tags.service.ts` on the client, for one the client reads itself. The client keeps an
icon the server already set, so a rule added to only one of them takes effect or not depending on which
way the feature happened to arrive.

`TagsHelper.FindTagsForIcon` is the inverse of that map and needs the same rule, not only the icons the
poi editor offers in `selectableItems`: `UpdateFeature` looks up the icon a feature already classifies
as to strip its tags before writing the new ones, and that icon can be any the classifier produces. The
`SymmetricalTagsCheck_ShouldPass` data rows are what keep the two directions in step - add the icon
there too, or the tags of the old icon survive a change and contradict the new ones.
