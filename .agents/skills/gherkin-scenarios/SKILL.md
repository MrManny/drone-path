---
name: gherkin-scenarios
description: Use this skill when drafting Gherkin scenarios from acceptance criteria or reviewing proposed scenarios for Drone Path Desktop, CLI, or MCP.
---

# Draft and review Gherkin scenarios

Read the issue, the nearest canonical feature, and the [specification ownership rules](../../../specs/README.md#ownership). Return proposed wording for a maintainer to apply. A human maintainer personally applies final edits under `specs/` and to every `.feature` file. When the task includes automation, implement the supporting steps and fixtures under `acceptance/`.

## Draft a scenario

Identify the rule, the actor, and an outcome the actor can observe. Locate existing coverage before proposing another scenario. Choose an example that distinguishes correct behavior from a plausible mistake. If the expected result is undecided, surface the question for the maintainer. [Introducing Example Mapping](https://cucumber.io/blog/bdd/example-mapping-introduction/)

Name the scenario for the behavior. Use Given for the facts that make the example meaningful, When for the event, and Then for a concrete observable result. Split a sequence when a later action tests a second rule. Keep related observations together when both establish the same promise. [Writing better Gherkin](https://cucumber.io/docs/bdd/better-gherkin/)

Retain an interface detail when changing it would change what the example proves. Put selectors, process startup, and protocol framing in the corresponding driver.

- **Desktop.** On the Review map, hovering labels a time and leaves playback in place. Clicking seeks. Name the gesture and the expected playhead time. The pixel coordinates used to trigger it belong in the driver. [Review map seeking](../../../specs/desktop/review-map-seek.feature)
- **CLI.** For an invalid latitude, show the invocation that triggers the error and the diagnostic a caller receives. Preserve the empty stdout assertion because scripts consume that channel. [Archive argument errors](../../../specs/archive/argument-errors.feature)
- **MCP.** To exercise offline filtering, name `archive_list_clips`, give it an offline availability filter, and identify the expected recording from a fixture with both online and offline clips. [Archive MCP tools](../../../specs/archive/mcp-tools.feature)

Use a short Background when its facts apply to every example in scope. Use Rule to group examples of one policy. Use a Scenario Outline when the same action and assertion explain every row. Use a step data table when several records participate in a single example. [Gherkin reference](https://cucumber.io/docs/gherkin/reference/)

## Worked example

These two draft scenarios use the same point on the Review map. Starting the video at a different time makes an accidental seek observable in the hover case and a missed seek observable in the click case.

```gherkin
Feature: Explore a recording from its flight path

  Background:
    Given I am reviewing "harbor-pass.mp4" with the video paused at 0 seconds

  Scenario: Hovering previews the time at a point on the flight path
    When I hover the flight path at 1 second
    Then the map labels the hovered point "0:01"
    And the video is at 0 seconds

  Scenario: Clicking a point seeks the video to that moment
    When I click the flight path at 1 second
    Then the video is at 1 second
```

## Review a proposal

Read the title and steps together. Can the actor observe the outcome? Can the fixture distinguish success from a broken implementation? For example, an offline filter tested against an all-offline archive would also pass if the filter were ignored. When suggesting a split or consolidation, identify the behavior each resulting scenario covers and preserve any interface-specific promise. Report the scenario, the ambiguity or coverage gap, and the smallest wording or example change that resolves it.
