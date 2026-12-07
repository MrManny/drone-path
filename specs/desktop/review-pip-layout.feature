Feature: Move, resize, and reset the Review Picture in picture map

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario: Dragging the move handle repositions the PiP map while dragging inside the map does not
    Given the Review layout is "Picture in picture"
    When I drag the PiP move handle by -200 and -120 pixels
    Then the PiP map moved by about -200 and -120 pixels without changing size
    And the PiP map stays inside the video pane
    When I drag across the flight path on the Review map at 1 second
    Then the PiP map remains in its moved position
    And the video is at 0 seconds

  Scenario: Resizing edges and corners clamps at minimum size and video pane bounds
    Given the Review layout is "Picture in picture"
    When I drag the "Resize PiP map from left edge" handle by -120 and 40 pixels
    Then the PiP map is wider by 120 pixels with its height unchanged
    When I drag the "Resize PiP map from top-left corner" handle by -60 and -80 pixels
    Then the PiP map grew in both width and height
    When I drag the "Resize PiP map from top-left corner" handle by 600 and 600 pixels
    Then the PiP map stops at the minimum usable size inside the video pane
