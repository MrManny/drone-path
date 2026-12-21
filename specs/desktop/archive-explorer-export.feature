Feature: Export footage and tracks from Atlas and Share & Connect

  Background:
    Given these indexed recordings belong to separate flights:
      | recording          | route             | recorded on | watched folder |
      | harbor-pass.mp4    | Harbor Promenade  | 2026-01-01  | Coast          |
      | harbor-evening.mp4 | South Jetty       | 2026-01-02  | Coast          |
      | ridge-survey.mp4   | Mountain Overlook | 2026-01-03  | Coast          |
    And I launch Drone Path Desktop
    And I set the GPS filter to "Yes"
    And I select the flight path for "harbor-pass.mp4" on the Archive map

  Scenario: Export a map video for the selected flight from the Export menu
    When I choose "Map video…" from the Export menu on the Archive map
    Then the main pane shows the player for "harbor-pass.mp4"
    And Map Studio is open in the Player
    When I render the map video from Map Studio
    Then "harbor-pass_map.mp4" contains the playable map video for "harbor-pass.mp4"

  Scenario: Export the selected flight track via Share & Connect
    When I choose "Flight track…" from the Export menu on the Archive map
    Then Share & Connect is open with the "Selected" scope
    When I export a combined GPX track to "selected-flight.gpx" from Share & Connect
    Then Drone Path reports "Track exported."
    And "selected-flight.gpx" contains only the tracks for "harbor-pass.mp4"

  Scenario: Export all filtered flights via Share & Connect
    When I switch to "Share & Connect" mode
    And I select the "Current Atlas filter" scope in Share & Connect
    And I export a combined GPX track to "filtered-flights.gpx" from Share & Connect
    Then Drone Path reports "Track exported."
    And "filtered-flights.gpx" contains only the tracks for "harbor-pass.mp4, harbor-evening.mp4, ridge-survey.mp4"

  Scenario: Share & Connect disables filtered export when no flights match
    When I search filenames for "no-such-recording"
    And I switch to "Share & Connect" mode
    And I select the "Current Atlas filter" scope in Share & Connect
    Then Share & Connect disables track export because "No flights match the selected scope."

  Scenario: Browse the Connect AI Assistants setup tab in Share & Connect
    When I switch to "Share & Connect" mode
    And I open the "Connect AI Assistants" tab in Share & Connect
    Then Share & Connect shows "Allowed Folders"
    And Share & Connect shows "Connect Your Assistant"
