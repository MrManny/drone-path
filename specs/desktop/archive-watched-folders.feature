Feature: Manage watched folders while browsing the archive

  Scenario: Add the first watched folder from the explorer
    Given Drone Path Desktop has no watched folders configured
    And the unindexed "Coast" folder contains "harbor-pass.mp4" with the Harbor Promenade route
    And I launch Drone Path Desktop
    When I choose "Add folder…" and select "Coast"
    Then the library summary shows "1 flight · 1 clip"
    And "Coast" is configured as a watched folder
    And the flight for "harbor-pass.mp4" is listed and mapped
    And the explorer updated without restarting Drone Path Desktop

  Scenario: Rescan picks up a recording copied into a watched folder
    Given these indexed recordings belong to separate flights:
      | recording        | route             | recorded on | watched folder |
      | harbor-pass.mp4  | Harbor Promenade  | 2026-01-01  | Coast          |
      | ridge-survey.mp4 | Mountain Overlook | 2026-01-02  | Mountains      |
    And I launch Drone Path Desktop
    And "jetty-pass.mp4" with the South Jetty route is copied into "Coast" after the startup scan finishes
    When I choose "Rescan" and the scan finishes
    Then all three flights are listed and mapped
    And the explorer updated without restarting Drone Path Desktop

  Scenario: Remove a watched folder from the explorer
    Given these indexed recordings belong to separate flights:
      | recording        | route             | recorded on | watched folder |
      | harbor-pass.mp4  | Harbor Promenade  | 2026-01-01  | Coast          |
      | ridge-survey.mp4 | Mountain Overlook | 2026-01-02  | Mountains      |
    And I launch Drone Path Desktop
    When I choose "Remove" for the "Mountains" watched folder
    Then only "Coast" remains configured as a watched folder
    And only the flight for "harbor-pass.mp4" is listed and mapped
    And the explorer updated without restarting Drone Path Desktop
    And "ridge-survey.mp4" still exists on disk

  Scenario: Reset and rebuild an archive index written by a newer schema version
    Given "Coast" is configured as a watched folder containing "harbor-pass.mp4" with the Harbor Promenade route
    And the local archive database has an unsupported newer schema version
    When I launch Drone Path Desktop
    Then an archive error notice warns that resetting will clear saved tags and offers an option to reset the index
    When I choose to reset the index and the scan finishes
    Then the error notice clears
    And the flight for "harbor-pass.mp4" is listed and mapped
