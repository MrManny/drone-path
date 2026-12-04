Feature: Show live telemetry in Review by default

  Scenario: Live speed and altitude show by default when export HUD is off
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    When I open "harbor-pass.mp4" from the flight sidepane
    Then the Review map strip shows live speed and altitude readouts
    And "Live telemetry" in the View menu is checked
    When I open Map appearance from the View menu
    Then the Speed and Altitude export HUD chips are off

  Scenario: Toggling Review live telemetry does not change export HUD
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane
    When I toggle "Live telemetry" in the View menu
    Then the Review map strip hides live telemetry readouts
    And 2D zoom controls remain visible in the Review map strip
    And "Live telemetry" in the View menu is unchecked
    When I open Map appearance from the View menu
    And I toggle the Speed export HUD chip
    And I close Map appearance
    Then the Review map strip hides live telemetry readouts
    When I toggle "Live telemetry" in the View menu
    Then the Review map strip shows live speed and altitude readouts
