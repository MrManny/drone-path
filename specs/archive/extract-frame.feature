Feature: Tolerate archive-only options in extract-frame

  Scenario: extract-frame ignores a carried-over archive database option
    Given a recording "harbor-morning.mp4" with a CAM meta track along "Harbor Promenade"
    And an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    When I run the extract-frame command "harbor-morning.mp4 --at 1 --json" with the archive database option carried over
    Then the command succeeds
    And standard error warns that "--archive-db" is ignored
    And standard output is a JSON array with 1 extracted keyframe
