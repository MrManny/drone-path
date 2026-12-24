Feature: Watch drone footage in fullscreen from Review

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario: Toggling fullscreen via the transport button keeps live footage telemetry visible
    Given I choose "On footage" from View → Live telemetry
    When I click the "Enter fullscreen" button in the transport bar
    Then the Review video frame is in fullscreen
    And the Review footage telemetry HUD is visible
    And the fullscreen playback controls are visible without an Esc exit chip
    And the transport bar shows the "Exit fullscreen" button
    When I click the "Exit fullscreen" button in the fullscreen controls
    Then the Review video frame is not in fullscreen
    And the transport bar shows the "Enter fullscreen" button

  Scenario: Pressing F11 enters fullscreen and pressing Escape exits cleanly
    When I press "F11"
    Then the Review video frame is in fullscreen
    When I press "Escape"
    Then the Review video frame is not in fullscreen
    And the transport bar shows the "Enter fullscreen" button

  Scenario: Floating fullscreen controls auto-hide after inactivity and reveal on pointer movement
    When I click the "Enter fullscreen" button in the transport bar
    Then the Review video frame is in fullscreen
    And the fullscreen playback controls are visible without an Esc exit chip
    When I wait for fullscreen inactivity
    Then the fullscreen playback controls are hidden
    When I move the pointer over the fullscreen video frame
    Then the fullscreen playback controls are visible without an Esc exit chip
    When I press "F11"
    Then the Review video frame is not in fullscreen

  Scenario: Exiting fullscreen restores the Picture-in-picture map position
    Given the Review layout is "Picture in picture"
    When I drag the PiP move handle by -120 and -80 pixels
    Then the PiP map moved by about -120 and -80 pixels without changing size
    When I click the "Enter fullscreen" button in the transport bar
    Then the Review video frame is in fullscreen
    When I press "Escape"
    Then the Review video frame is not in fullscreen
    And the PiP map remains in its moved position
