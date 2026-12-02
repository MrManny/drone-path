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
