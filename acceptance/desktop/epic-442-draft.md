# Archive-first desktop explorer acceptance drafts

These scenarios consolidate the proposals for epic #442 into Gherkin for maintainer review. Each section names its source issue and proposed desktop feature file.

The two spatial discovery scenarios below are proposed replacements for the corresponding existing scenarios. The desktop suite picks up the scenarios after a maintainer applies them as canonical features and the acceptance harness supports their steps.

## Explorer launch and player swap (#494)

Proposed file `archive-explorer.feature`. Move the map-path scenario here from `archive-map-review.feature`, or apply it to that file in place.

```gherkin
Feature: Browse flights in the archive-first explorer

  Scenario: First launch guides me through setting up a flight archive
    Given Drone Path Desktop has no watched folders configured
    When I launch Drone Path Desktop
    Then the Archive map is visible beside the flight sidepane
    And the sidepane offers "Add folder…" and "Open file…"

  Scenario: Launching with indexed flights opens the archive explorer
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    Then the flight sidepane lists both recordings
    And the Archive map initially frames both flight paths

  Scenario: Open a recording from its map path and return with the sidepane collapsed
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    When I collapse the flight sidepane
    Then the Archive map fills the workspace width
    When I expand the flight sidepane
    Then the flight sidepane is visible beside the Archive map
    When I select the flight path for "harbor-pass.mp4" on the Archive map
    Then "harbor-pass.mp4" is selected in the Archive workspace
    When I open the selected recording from the Archive map
    Then the main pane shows the player for "harbor-pass.mp4" with its per-clip mini-map and playback controls
    And the flight sidepane is visible beside the player
    When I collapse the flight sidepane
    Then the player fills the workspace width
    When I expand the flight sidepane
    Then the flight sidepane is visible beside the player
    When I collapse the flight sidepane and choose "Back to map"
    Then the Archive map fills the workspace width again
    When I expand the flight sidepane
    Then "harbor-pass.mp4" is still selected in the Archive workspace
```

## Explorer context and spatial discovery (#495)

Proposed file `archive-review-context.feature`.

```gherkin
Feature: Keep my place while reviewing recordings

  Background:
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop

  Scenario: Return to the same filtered map after reviewing a recording
    Given I search filenames for "harbor"
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade
    And I select the flight path for "harbor-pass.mp4" on the Archive map
    When I open the selected recording from the Archive map
    Then the main pane shows the player for "harbor-pass.mp4"
    When I choose "Back to map"
    Then the Archive map restores the center and zoom from before review
    And the filename search is still "harbor" and the GPS filter is still "Yes"
    And only the flight for "harbor-pass.mp4" is listed and mapped
    And "harbor-pass.mp4" is selected in the Archive workspace

  Scenario: Switch clips directly from the flight sidepane
    Given the archive also contains enough GPS-equipped flights with hyphenated filenames to make the sidepane scroll
    And the flights for "harbor-pass.mp4" and "ridge-survey.mp4" are adjacent in the flight sidepane
    And I set the GPS filter to "Yes" and search filenames for "-"
    And the flight cards for "harbor-pass.mp4" and "ridge-survey.mp4" are expanded and visible in a scrolled sidepane
    When I open "harbor-pass.mp4" from the flight sidepane
    Then the main pane shows the player for "harbor-pass.mp4"
    When I open "ridge-survey.mp4" from the flight sidepane
    Then the main pane shows the player for "ridge-survey.mp4"
    And the sidepane retains its scroll position and both flight cards remain expanded
    And the filename search is still "-" and the GPS filter is still "Yes"

  Scenario: Open a standalone recording while browsing indexed flights
    Given "standalone.mp4" is outside the watched folder
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade
    And I select the flight path for "harbor-pass.mp4" on the Archive map
    When I open "standalone.mp4" using "File → Open…"
    Then the main pane shows the player for "standalone.mp4"
    When I choose "Back to map"
    Then the configured watched folders and indexed recordings are the same as before
    And the Archive map restores the center and zoom from before review
    And the GPS filter is still "Yes"
    And "harbor-pass.mp4" is selected in the Archive workspace
```

Proposed update to `what-filmed-here.feature`.

```gherkin
Feature: Review a recording at a spot found on the Archive map

  Scenario: Open a point-search match and return to the same search
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    Then the point search results list "harbor-pass.mp4"
    When I open "harbor-pass.mp4" from the point search results
    Then the main pane shows the player for "harbor-pass.mp4"
    And the Review playhead is positioned near 1 second
    When I choose "Back to map"
    Then "What filmed here?" is still active
    And the point marker is still at "Lakeside Pier"
    And the point search results list "harbor-pass.mp4"
```

## On-demand export (#496)

Proposed file `archive-explorer-export.feature`.

```gherkin
Feature: Export footage and tracks from the archive explorer

  Background:
    Given a watched folder with these indexed recordings in separate flights:
      | recording          | route             |
      | harbor-pass.mp4    | Harbor Promenade  |
      | harbor-evening.mp4 | South Jetty       |
      | ridge-survey.mp4   | Mountain Overlook |
    And I launch Drone Path Desktop
    And I search filenames for "harbor"
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade and South Jetty
    And I select the flight path for "harbor-pass.mp4" on the Archive map

  Scenario: Export an overlay video for the selected recording from the map
    When I choose "Export video…" for the selected recording on the Archive map
    Then the "Export video" dialog shows the overlay preview for "harbor-pass.mp4"
    And the Archive map remains in the main pane
    When I start the export and save it as "harbor-overlay.mp4"
    Then Drone Path reports "Export finished."
    And "harbor-overlay.mp4" is a playable overlay video for the Harbor Promenade flight
    When I close the video export dialog
    Then the Archive map has the same center, zoom, and selection as before export
    And the filename search is still "harbor" and the GPS filter is still "Yes"

  Scenario Outline: Export tracks at the requested scope
    When I open "<action>" from "<source>"
    Then the "<dialog>" dialog describes the export scope
    When I export a GPX track to "flights.gpx"
    Then Drone Path reports "Archive exported."
    And "flights.gpx" contains only the tracks for "<recordings>"
    When I choose "Done"
    Then the Archive map has the same center, zoom, and selection as before export
    And the filename search is still "harbor" and the GPS filter is still "Yes"

    Examples:
      | action        | source                | dialog         | recordings                          |
      | Export track… | the selected map path | Export flight  | harbor-pass.mp4                     |
      | Export…       | the flight sidepane   | Export archive | harbor-pass.mp4, harbor-evening.mp4 |

  Scenario Outline: Export from the open player
    Given I open "harbor-pass.mp4" from the flight sidepane
    When I choose "<action>" from the File menu
    And I complete the export to "<output>"
    Then "<output>" contains the <content> for "harbor-pass.mp4"
    And the main pane still shows the player for "harbor-pass.mp4"

    Examples:
      | action            | output             | content                |
      | Export video…     | review-overlay.mp4 | playable overlay video |
      | Export telemetry… | review-track.gpx   | GPX track              |
```

## Search, filters, and watched folders (#497)

Proposed file `archive-explorer-filters.feature`.

```gherkin
Feature: Find flights using the flight sidepane and Archive map

  Background:
    Given these indexed recordings belong to separate flights:
      | recording        | route            | recorded on | watched folder |
      | harbor-early.mp4 | Harbor Promenade | 2026-01-01  | Coast          |
      | harbor-late.mp4  | South Jetty      | 2026-01-05  | Coast          |
      | ridge-late.mp4   | Alpine Ridge     | 2026-01-10  | Mountains      |
    And I launch Drone Path Desktop

  Scenario: Combine a date range with filename search, then clear both
    When I set the date range from "2026-01-05" to "2026-01-10"
    Then only the flights for "harbor-late.mp4" and "ridge-late.mp4" are listed and mapped
    When I search filenames for "harbor"
    Then only the flight for "harbor-late.mp4" is listed and mapped
    When I change the filename search to "missing"
    Then the sidepane reports that no filenames match
    And the Archive map has no flight paths
    When I choose "Clear all"
    Then the filename search and both date fields are empty
    And all three flights are listed and mapped again

  Scenario: Filter by watched-folder name
    When I enter "Mountains" in "Location or folder"
    Then only the flight for "ridge-late.mp4" is listed and mapped

  Scenario: Find tracks near the coordinates of Lakeside Pier
    When I enter "46.6195, 14.2635" in "Location or folder"
    Then only the flights for "harbor-early.mp4" and "harbor-late.mp4" are listed and mapped

  Scenario: Filter by the current map view
    Given the Archive map shows Harbor Promenade and South Jetty with Alpine Ridge outside the viewport
    When I enable "Only in current map view"
    Then only the flights for "harbor-early.mp4" and "harbor-late.mp4" are listed and mapped
    When I pan the map so that only Alpine Ridge is in view
    Then only the flight for "ridge-late.mp4" is listed and mapped
    When I choose "Clear all"
    Then "Only in current map view" is off
    And all three flights are listed and available on the Archive map
```

Proposed file `archive-watched-folders.feature`.

```gherkin
Feature: Manage watched folders while browsing the archive

  Scenario: Add the first watched folder from the explorer
    Given Drone Path Desktop has no watched folders configured
    And the unindexed "Coast" folder contains "harbor-pass.mp4" with the Harbor Promenade route
    And I launch Drone Path Desktop
    When I choose "Add folder…" and select "Coast"
    Then the explorer reports that the scan finished
    And "Coast" is configured as a watched folder
    And the flight for "harbor-pass.mp4" is listed and mapped in the same explorer session

  Scenario: Rescan a watched folder and remove a different watched folder
    Given these indexed recordings belong to separate flights:
      | recording        | route             | recorded on | watched folder |
      | harbor-pass.mp4  | Harbor Promenade  | 2026-01-01  | Coast          |
      | ridge-survey.mp4 | Mountain Overlook | 2026-01-02  | Mountains      |
    And I launch Drone Path Desktop
    And "jetty-pass.mp4" with the South Jetty route is copied into "Coast" after the startup scan finishes
    When I choose "Rescan" in the explorer and the scan finishes
    Then the flights for all three recordings are listed and mapped
    When I remove "Mountains" using the explorer's watched-folder controls
    Then only "Coast" remains configured as a watched folder
    And only the flights for "harbor-pass.mp4" and "jetty-pass.mp4" are listed and mapped in the same explorer session
    And "ridge-survey.mp4" still exists on disk
```

## Harness notes

- Extend the isolated desktop fixture to support empty archives, multiple roots, explicit capture dates, and recordings outside the watched folders. Keep capture dates consistent across media metadata and telemetry where applicable. Use the existing named routes and Lakeside Pier point.
- Check the map's center and zoom in a fixed-size window for review round-trips. Distinguish filtered-out paths from paths outside the viewport or grouped into clusters.
- Use fixture paths for native file and folder dialogs and temporary destinations for exports. Check exported GPX geometry against the fixture routes and confirm video output decodes. Keep tile requests local when exercising rendering.
- Synchronize scans on completion and library refresh. A short fixture scan can finish before a progress message is observable.
