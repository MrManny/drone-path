Feature: Reject invalid archive command arguments

  Scenario Outline: Invalid archive query arguments are rejected
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    When I run the archive command "<command>"
    Then the command fails with the error "<message>"
    And nothing is written to standard output

    Examples:
      | command                                      | message                                                        |
      | list --min-dist -5                           | expected a nonnegative distance in meters                      |
      | near 91,0                                    | expected a latitude,longitude pair within ±90 and ±180 degrees |
      | list --after 2026-02-01 --before 2026-01-01  | expected --after at or before --before                         |
      | list --in-bbox 1,2,3                         | expected a bounding box as south,west,north,east               |
      | list --status lost                           | expected online or offline status                              |
      | list --min-smoothness 2                      | expected a smoothness score between 0 and 1                    |
      | export-map flights.txt                       | expected an .html output file                                  |
      | sharpness harbor-morning.mp4 --json --ndjson | specify either --json or --ndjson, not both                    |
      | sharpness missing.mp4                        | clip is not indexed in archive: missing.mp4                    |
