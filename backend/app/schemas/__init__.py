from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

RoleName = Literal["system_admin", "institution_admin", "faculty", "technician", "student", "viewer"]
USERNAME = r"^[a-zA-Z0-9_.\-]{3,40}$"


class Login(BaseModel):
    username: str = Field(max_length=80)
    password: str = Field(max_length=128)


class Register(BaseModel):
    username: str = Field(pattern=USERNAME)
    full_name: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=10, max_length=128)


class UserCreate(Register):
    role: RoleName = "student"
    institution_id: int | None = None
    batch_id: int | None = None
    roll_number: str = Field(default="", max_length=60)


class UserUpdate(BaseModel):
    active: bool | None = None
    role: RoleName | None = None
    batch_id: int | None = None


class PasswordChange(BaseModel):
    current: str = Field(max_length=128)
    new: str = Field(min_length=10, max_length=128)


class DeviceIn(BaseModel):
    device_uid: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$")
    name: str = Field(min_length=1, max_length=120)
    group_name: str = Field(default="", max_length=80)
    controller: Literal["ATmega2560", "ESP32", "RaspberryPi", "XIAO-ESP32C6", "Simulated"]
    connection: Literal["mqtt", "serial"] = "mqtt"
    capabilities: list[str] = Field(default_factory=list, max_length=20)
    hardware_revision: str = Field(default="", max_length=32)
    config: dict = Field(default_factory=dict)


class SerialStart(BaseModel):
    port: str = Field(max_length=120, pattern=r"^(COM\d{1,3}|/dev/tty[A-Za-z0-9_.\-]+|MOCK|MOCK-EXG|tcp://[A-Za-z0-9.\-]{1,253}:\d{2,5})$")
    baud: Literal[9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600] = 115200


class HardwareCommand(BaseModel):
    command: str = Field(pattern=r"^[A-Za-z0-9 ]{1,20}$")


class FirmwareFlash(BaseModel):
    image: str = Field(pattern=r"^SH-[A-Z]{2,6}-\d{3}$")
    # USB serial ports only (Bluetooth and Wi-Fi links cannot reprogram a board; checked again on the server).
    port: str = Field(max_length=120, pattern=r"^(COM\d{1,3}|/dev/tty(USB|ACM)[0-9]{1,3})$")


class WifiSetup(BaseModel):
    """Board Wi-Fi network, stored in the board's NVS over USB. Never logged or stored by the server."""

    action: Literal["set", "clear", "status"]
    ssid: str = Field(default="", max_length=32)
    password: str = Field(default="", max_length=63)
    token: str = Field(default="", max_length=48, pattern=r"^[A-Za-z0-9_\-.]*$")

    @model_validator(mode="after")
    def _check(self):
        if self.action == "set":
            if not 1 <= len(self.ssid.encode("utf-8")) <= 32:
                raise ValueError("The network name must be 1 to 32 bytes")
            n = len(self.password.encode("utf-8"))
            if n and not 8 <= n <= 63:
                raise ValueError("A WPA password is 8 to 63 characters (leave it empty for an open network)")
            if "\x00" in self.ssid + self.password:
                raise ValueError("Invalid character")
        return self


class CalibrationIn(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    sensor_uid: str = Field(min_length=1, max_length=64)
    device_uid: str = Field(default="", max_length=64)
    offset: float = 0
    gain: float = Field(default=1, gt=0, le=1e6)
    baseline: float = 0
    adc_reference_v: float = Field(default=5.0, gt=0, le=5.5)
    adc_bits: int = Field(default=10, ge=8, le=24)
    conversion_factor: float = 1
    unit: str = Field(default="V", max_length=20)
    validated: bool = False
    reference: str = Field(default="", max_length=200)
    notes: str = Field(default="", max_length=2000)


class SessionUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    notes: str | None = Field(default=None, max_length=4000)
    observations: str | None = Field(default=None, max_length=8000)


class Review(BaseModel):
    remarks: str = Field(max_length=4000)
    grade: float | None = Field(default=None, ge=0, le=100)


class FilterRequest(BaseModel):
    channel: str = Field(max_length=20)
    steps: list[dict] = Field(default_factory=list, max_length=8)


class AnalyzeRequest(BaseModel):
    channel: str = Field(max_length=20)
    sample_rate: float = Field(gt=0, le=20000)
    samples: list[float] = Field(min_length=32, max_length=100_000)
    steps: list[dict] = Field(default_factory=list, max_length=8)


class Assignment(BaseModel):
    experiment_code: str
    batch_id: int
    instructions: str = Field(default="", max_length=4000)
    due_date: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")


class QuestionIn(BaseModel):
    text: str = Field(min_length=3, max_length=600)
    options: list[str] = Field(min_length=2, max_length=6)
    correct_index: int = Field(ge=0, le=5)
    explanation: str = Field(default="", max_length=600)


class QuizIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    experiment_code: str = Field(default="", max_length=20)
    questions: list[QuestionIn] = Field(min_length=1, max_length=50)


class Answers(BaseModel):
    answers: list[int] = Field(max_length=50)


class FaultAnswer(BaseModel):
    fault_code: str = Field(max_length=40)


class NamedItem(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    parent_id: int | None = None


class Ask(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    experiment_code: str = Field(default="", max_length=20)
    session_id: int | None = None
    use_external: bool = False
    share_recording: bool = False


class Knowledge(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    source: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=20, max_length=100_000)


class Consent(BaseModel):
    ai_consent: bool


class Anatomy(BaseModel):
    organ: str = Field(pattern=r"^[a-z_]{3,20}$")
