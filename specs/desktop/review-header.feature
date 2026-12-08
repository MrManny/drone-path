Feature: Know which recording is open in Review

  Scenario: The Review header names the open recording and its date
    Given these indexed recordings belong to separate flights:
      | recording        | route            | recorded on | watched folder |
      | harbor-early.mp4 | Harbor Promenade | 2026-01-01  | Coast          |
      | ridge-late.mp4   | Alpine Ridge     | 2026-01-10  | Mountains      |
    And I launch Drone Path Desktop
    When I open "harbor-early.mp4" from the flight sidepane
    Then the Review header shows "harbor-early.mp4" recorded on "January 1, 2026"
    When I expand the flight sidepane
    And I open "ridge-late.mp4" from the flight sidepane
    Then the Review header shows "ridge-late.mp4" recorded on "January 10, 2026"
    When I choose "Back to Overview"
    Then the Review header shows "Flight workspace"
