import { ApiProperty } from "@nestjs/swagger";
import { IsDefined, IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from "class-validator";

export class AdminLoginDto {
  @ApiProperty({ example: "admin@1handindia.com" })
  @IsDefined()
  @IsNotEmpty()
  @IsEmail()
  @MaxLength(160)
  email!: string;

  @ApiProperty({ example: "Use a secure admin password." })
  @IsDefined()
  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @MaxLength(200)
  password!: string;
}
