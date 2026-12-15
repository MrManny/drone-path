Feature: Compare and review shots of a location in Desktop
  To pick the best pass over a landmark and inspect its framing
  Drone Path Desktop compares continuous shots in the Archive tray and opens them at the chosen pass in Review.

  Scenario: Compare separate passes in the Archive bottom tray
    Given a watched folder with "pier.mp4" having two smooth glides filming "Lakeside Pier" and "flyby.mp4" facing away
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    And I switch to the "Shots" tab in the Archive bottom tray
    Then the Shots tab lists only shots from "pier.mp4" and never "flyby.mp4":
      | start | end  | mean center distance |
      | 30 s  | 36 s | ~10%                 |
      | 10 s  | 13 s | ~40%                 |
    When I sort the shots by "Closest to center"
    Then the Shots tab puts the 30 to 36 second shot from "pier.mp4" first

  Scenario: Find a usable shot on a disconnected drive
    Given the indexed drive is disconnected
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    And I switch to the "Shots" tab in the Archive bottom tray
    And I filter shots to at least 4 seconds
    Then the Shots tab shows only the 30 to 36 second shot from "pier.mp4" marked "Offline"

  Scenario: Missing camera data interrupts a pass
    Given the camera samples at 32 and 33 seconds in "pier.mp4" are unavailable
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    And I switch to the "Shots" tab in the Archive bottom tray
    And I filter shots to at least 4 seconds
    Then the Shots tab shows no matching shots

  Scenario: Review the second pass
    Given a watched folder with "pier.mp4" having two smooth glides filming "Lakeside Pier" and "flyby.mp4" facing away
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    And I switch to the "Shots" tab in the Archive bottom tray
    And I click the 30 to 36 second shot for "pier.mp4" in the Archive bottom tray
    Then Review opens "pier.mp4" paused at 30 seconds
    And the Review timeline highlights 30 to 36 seconds
    And the Review map shows a reference pin for the searched point
    And the Review timeline shows a smooth glide and the estimated distance from frame center for 30 to 36 seconds
