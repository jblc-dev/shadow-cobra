import logging
import queue

from backend.playback.mpv import MPVPlayerController
from backend.playback.stream_manager import StreamManager


class MusicPlayer:

    def __init__(self):
        self.queue = queue.Queue()
        self.mpv = MPVPlayerController()
        self.worker_manager = StreamManager(self.queue)
        self.worker_manager.start()
        self.volume = 100

    def add_track(self, track):
        self.queue.put(track)

    def play(self):
        try:
            stream_pipe = self.worker_manager.get_active_stream()
        except Exception:
            logging.exception("Failed to prepare stream")
            return False
        if stream_pipe is None:
            return False
        return self.mpv.start_player(stream_pipe, volume=self.volume)

    def pause(self):
        self.mpv.pause_song()

    def resume(self):
        self.mpv.start_song()

    def set_volume(self, level):
        self.volume = max(0, min(100, int(level)))
        self.mpv.set_volume(self.volume)

    def skip(self):
        self.mpv.clean_up()
        self.worker_manager.skip()
        stream_pipe = self.worker_manager.get_active_stream(timeout=1.0)
        if stream_pipe is not None:
            self.mpv.start_player(stream_pipe, volume=self.volume)

    def stop(self):
        self.mpv.clean_up()
        self.worker_manager.stop()

    def wait(self):
        if self.mpv.process is not None:
            self.mpv.process.wait()
