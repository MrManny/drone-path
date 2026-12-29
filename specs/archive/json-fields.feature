Feature: Project archive JSON output
  To keep scriptable JSON output compact by default while allowing callers to request any needed fields
  Drone Path projects archive JSON records to lean defaults and supports opt-in --fields selection.

  Scenario: Listing recordings as JSON uses the lean default projection
    Given an archive containing these indexed recordings:
      | recording        | route            | availability | media type | tags              |
      | harbor-video.mp4 | Harbor Promenade | online       | video      | Castle, Golden hr |
      | pier-photo.jpg   | South Jetty      | online       | photo      |                   |
      | ridge-video.mp4  | Alpine Ridge     | offline      | video      |                   |
    When I run the archive command "list --json"
    Then the listed JSON clips have exact fields:
      | recording        | fields                                                   | video fields |
      | harbor-video.mp4 | path, mediaType, cameraCreationTime, tags, video         | durationSec  |
      | pier-photo.jpg   | path, mediaType, cameraCreationTime                      |              |
      | ridge-video.mp4  | path, mediaType, availability, cameraCreationTime, video | durationSec  |

  Scenario: Listing recordings as JSON with --fields all returns full clip records
    Given an archive containing these indexed recordings:
      | recording        | route            | media type |
      | harbor-video.mp4 | Harbor Promenade | video      |
      | pier-photo.jpg   | South Jetty      | photo      |
    When I run the archive command "list --json --fields all"
    Then each listed JSON clip includes the full archive fields:
      | recording        | video fields                           |
      | harbor-video.mp4 | fps, frames, width, height, durationSec |
      | pier-photo.jpg   |                                        |

  Scenario: Listing recordings as JSON with --fields projects only the requested fields
    Given an archive containing these indexed recordings:
      | recording        | route            | availability |
      | harbor-video.mp4 | Harbor Promenade | online       |
    When I run the archive command "list --json --fields path,availability,video.fps"
    Then the listed JSON clips have exact fields:
      | recording        | fields                    | video fields |
      | harbor-video.mp4 | path, availability, video | fps          |

  Scenario: Listing shot segments as JSON collapses embedded clip objects to path
    Given an archive containing these indexed recordings:
      | recording        | route            |
      | harbor-video.mp4 | Harbor Promenade |
    When I run the archive command "list --segment-type smooth-glide --json"
    Then the listed shot segments have lean clip references:
      | recording        | type         |
      | harbor-video.mp4 | smooth-glide |
