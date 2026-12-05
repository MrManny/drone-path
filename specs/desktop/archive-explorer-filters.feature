Feature: Find flights using the flight sidepane and Archive map

  Background:
    Given these indexed recordings belong to separate flights:
      | recording        | route            | recorded on | watched folder |
      | harbor-early.mp4 | Harbor Promenade | 2026-01-01  | Coast          |
      | harbor-late.mp4  | South Jetty      | 2026-01-05  | Coast          |
      | ridge-late.mp4   | Alpine Ridge     | 2026-01-10  | Mountains      |
    And I launch Drone Path Desktop

  Scenario: Combine a date range with filename search
    When I set the date range from "2026-01-05" to "2026-01-10"
    Then only the flights for "harbor-late.mp4" and "ridge-late.mp4" are listed and mapped
    When I search filenames for "harbor"
    Then only the flight for "harbor-late.mp4" is listed and mapped

  Scenario: Show an empty state when no filenames match
    When I search filenames for "missing"
    Then the sidepane shows "No filenames match your search."
    And the Archive map has no flight paths

  Scenario: Clear all resets active filters
    Given I set the date range from "2026-01-05" to "2026-01-10"
    And I search filenames for "harbor"
    And I enable "Only in current map view"
    When I choose "Clear all"
    Then the filename search and both date fields are empty
    And "Only in current map view" is off
    And all three flights are listed and mapped

  Scenario: Filter by watched-folder name
    When I enter "Mountains" in "Location or folder"
    Then only the flight for "ridge-late.mp4" is listed and mapped

  Scenario: Find flights within 5 km of the Lakeside Pier coordinates
    When I enter "46.6195, 14.2635" in "Location or folder"
    Then only the flights for "harbor-early.mp4" and "harbor-late.mp4" are listed and mapped

  Scenario: Filter by the current map view
    Given I pan and zoom the Archive map to a view of Harbor Promenade and South Jetty
    And Alpine Ridge is outside the Archive map view
    When I enable "Only in current map view"
    Then only the flights for "harbor-early.mp4" and "harbor-late.mp4" are listed and mapped
    When I pan and zoom the Archive map to a view of Alpine Ridge
    Then only the flight for "ridge-late.mp4" is listed and mapped
