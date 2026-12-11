Feature: Show the estimated camera view on the 2D Review map

  Scenario: Scrubbing updates the estimated camera footprint on the 2D Review map
    Given a watched folder with a camera-telemetry recording "harbor-camera.mp4" whose camera points north at 2 seconds and south at 5 seconds
    And I launch Drone Path Desktop
    And I open "harbor-camera.mp4" from the flight sidepane
    And the playhead is at 2 seconds
    When I toggle "Camera view" on the Review map
    Then the Review map shows the estimated camera view footprint
    When the playhead moves to 5 seconds
    Then the Review map updates the estimated camera view footprint

  Scenario: Missing camera orientation clears the footprint and reports unavailable
    Given a watched folder with a camera-telemetry recording "harbor-gap.mp4" whose camera points north at 2 seconds and has no camera orientation at 5 seconds
    And I launch Drone Path Desktop
    And I open "harbor-gap.mp4" from the flight sidepane
    And the playhead is at 2 seconds
    And I toggle "Camera view" on the Review map
    Then the Review map shows the estimated camera view footprint
    When the playhead moves to 5 seconds
    Then the Review map clears the camera view footprint
    And the Review map reports "Camera view unavailable"
